/** @type {import('./_venera_.js')} */

/**
 * 读漫屋 (dumanwu) Venera 漫画源
 *
 * 章节图片说明：
 * 页面里的 <div class="readerContainer" data-id="N"> 与一段打包混淆脚本里
 * 的 __c0rstXX 字符串，按 data-id 取固定密钥表第 N 项，先 Base64 解码、
 * 逐字节异或、再 Base64 解码即可得到图片 URL 数组。
 * 这里对密钥做了全表兜底，避免站点调整 data-id 后失效。
 */
class DumanwuComicSource extends ComicSource {
    name = "读漫屋"
    key = "dumanwu"
    version = "1.0.0"
    minAppVersion = "1.0.0"

    // 本地导入可留空；放到自己的仓库后改成 raw js 地址即可自动更新
    url = ""

    baseUrl() {
        let d = "";
        try {
            d = this.loadSetting("domain");
        } catch (e) { }
        if (!d) d = "http://m.dumanwu1.com";
        return d.replace(/\/+$/, "");
    }

    headers(referer) {
        return {
            "User-Agent": "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
            "Accept": "application/json, text/html, */*",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "X-Requested-With": "XMLHttpRequest",
            "Referer": referer || this.baseUrl() + "/"
        };
    }

    // ---------- 工具 ----------

    parseJsString(t) {
        // 解包参数用的是 JS 字符串字面量，这里手动反转义，避免依赖 eval
        t = t.trim();
        let q = t[0];
        let body = t.slice(1, t.lastIndexOf(q));
        return body.replace(/\\(.)/g, (m, c) => {
            if (c === "n") return "\n";
            if (c === "r") return "\r";
            if (c === "t") return "\t";
            return c;
        });
    }

    // 解 Dean-Edwards packer 混淆的 <script>
    unpackPacked(html) {
        let start = html.indexOf("eval(function(p,a,c,k,e,d)");
        if (start < 0) return "";
        let h = /',(\d+),(\d+),'/.exec(html.slice(start));
        if (!h) return "";
        let hIndex = start + h.index;
        let callOpen = html.lastIndexOf("(", hIndex);
        let tail = html.indexOf(",0,{}))", hIndex);
        if (callOpen < 0 || tail < 0) return "";
        let argText = html.slice(callOpen + 1, tail + 5);

        // 按顶层逗号切分实参
        let args = [], depth = 0, quote = null, esc = false, seg = 0;
        for (let i = 0; i < argText.length; i++) {
            let c = argText[i];
            if (quote) {
                if (esc) { esc = false; continue; }
                if (c === "\\") { esc = true; continue; }
                if (c === quote) quote = null;
                continue;
            }
            if (c === "'" || c === '"') { quote = c; continue; }
            if (c === "(" || c === "[" || c === "{") depth++;
            else if (c === ")" || c === "]" || c === "}") depth--;
            else if (c === "," && depth === 0) {
                args.push(argText.slice(seg, i).trim());
                seg = i + 1;
            }
        }
        args.push(argText.slice(seg).trim());
        if (args.length < 4) return "";

        let packed = this.parseJsString(args[0]);
        let radix = parseInt(args[1], 10);
        let count = parseInt(args[2], 10);
        let dictText = args[3].replace(/\.split\(.*\)\s*$/, "");
        let dict = this.parseJsString(dictText).split("|");

        function token(n) {
            return (n < radix ? "" : token(parseInt(n / radix))) +
                ((n % radix) > 35 ? String.fromCharCode(n % radix + 29) : (n % radix).toString(36));
        }

        let out = packed;
        for (let i = count - 1; i >= 0; i--) {
            if (dict[i]) {
                out = out.replace(new RegExp("\\b" + token(i) + "\\b", "g"), () => dict[i]);
            }
        }
        return out;
    }

    // 纯 JS Base64 解码，返回 latin1 二进制字符串（不做 UTF-8 解码）
    b64decode(str) {
        const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=";
        let out = "", i = 0;
        while (i < str.length) {
            let c1 = alpha.indexOf(str[i++]);
            let c2 = alpha.indexOf(str[i++]);
            let c3 = alpha.indexOf(str[i++]);
            let c4 = alpha.indexOf(str[i++]);
            if (c1 < 0 || c2 < 0) break;
            let n = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
            if (c3 === 64) out += String.fromCharCode((n >> 16) & 255);
            else if (c4 === 64) out += String.fromCharCode((n >> 16) & 255, (n >> 8) & 255);
            else out += String.fromCharCode((n >> 16) & 255, (n >> 8) & 255, n & 255);
        }
        return out;
    }

    decodeImages(html) {
        let plain = this.unpackPacked(html);
        let m = /var\s+__c0rst\w*\s*=\s*"([A-Za-z0-9+/=]{100,})"/.exec(plain);
        if (!m) throw "图片数据解析失败";
        let step1 = this.b64decode(m[1]);

        const keys = [
            "smkhy258", "smkd95fv", "md496952", "cdcsdwq", "vbf2a256",
            "cawf151c", "cd56cvda", "8kihnt9", "dso15tlo", "5ko6plhy"
        ];

        let tryKey = (key) => {
            let x = "";
            for (let i = 0; i < step1.length; i++) {
                x += String.fromCharCode(step1.charCodeAt(i) ^ key.charCodeAt(i % key.length));
            }
            try {
                let arr = JSON.parse(this.b64decode(x));
                return Array.isArray(arr) ? arr : null;
            } catch (e) {
                return null;
            }
        };

        // 优先使用页面指定的 data-id，失败再全表尝试
        let idx = /class="readerContainer"[^>]*data-id="(\d+)"/.exec(html);
        let first = idx ? (parseInt(idx[1], 10) % keys.length) : 0;
        let res = tryKey(keys[first]);
        if (res) return res;
        for (let i = 0; i < keys.length; i++) {
            if (i === first) continue;
            res = tryKey(keys[i]);
            if (res) return res;
        }
        throw "图片密钥解析失败";
    }

    // ---------- 列表解析 ----------

    parseListNode(el) {
        let a = el.querySelector("a");
        let href = a ? a.attributes["href"] : null;
        let m = /^\/([A-Za-z0-9]+)\/?$/.exec(href || "");
        if (!m) return null;
        let img = el.querySelector("img");
        let cover = img ? (img.attributes["data-src"] || img.attributes["src"] || "") : "";
        let titleEl = el.querySelector(".detail-title") || el.querySelector("h2");
        let subEl = el.querySelector(".chap-detail") || el.querySelector("p");
        return new Comic({
            id: m[1],
            title: titleEl ? titleEl.text.trim() : "",
            subTitle: subEl ? subEl.text.trim() : "",
            cover: cover,
            tags: [],
            description: ""
        });
    }

    parseJsonComic(e) {
        let cover = e.imgurl || "";
        if (!cover && e.coverPic) {
            cover = "https://p6.ecombdimg.com/" + e.coverPic.replace(/^\//, "") + "~tplv-scl3phc04j-image.jpeg";
        }
        return new Comic({
            id: e.id,
            title: e.name || e.bookName || "",
            subTitle: e.remarks || e.latestChapterName || e.author || "",
            cover: cover,
            tags: [],
            description: e.intro || ""
        });
    }

    async loadRankList(path, type, page) {
        let p = page || 1;
        let url = this.baseUrl() + path;
        if (p > 1) {
            let res = await Network.post(url, this.headers(), "s=" + type + "&p=" + p);
            if (res.status !== 200) throw "状态码: " + res.status;
            let j = JSON.parse(res.body);
            if (j.code != 200) return { comics: [], maxPage: p };
            return { comics: (j.data || []).map(e => this.parseJsonComic(e)), maxPage: 5 };
        }
        let res = await Network.get(this.baseUrl() + "/" + path.split("/").pop() + "/" + type + "/", this.headers());
        if (res.status !== 200) throw "状态码: " + res.status;
        let doc = new HtmlDocument(res.body);
        let list = doc.querySelectorAll(".rank-list li").map(e => this.parseListNode(e)).filter(c => c);
        doc.dispose();
        return { comics: list, maxPage: list.length >= 20 ? 5 : 1 };
    }

    // ---------- Venera 配置 ----------

    explore = [
        {
            title: "首页推荐",
            type: "multiPartPage",
            load: async (page) => {
                let res = await Network.get(this.baseUrl() + "/", this.headers());
                if (res.status !== 200) throw "状态码: " + res.status;
                let doc = new HtmlDocument(res.body);
                let sections = doc.querySelectorAll(".view-box .view-list").map(section => {
                    let titleEl = section.querySelector("h3");
                    let comics = section.querySelectorAll(".view-ul li")
                        .map(e => this.parseListNode(e)).filter(c => c);
                    return { title: titleEl ? titleEl.text.trim() : "推荐", comics: comics };
                }).filter(p => p.comics.length > 0);
                doc.dispose();
                return sections;
            }
        },
        {
            title: "排行榜",
            type: "multiPageComicList",
            load: async (page) => {
                return this.loadRankList("/data/rank", 1, page);
            }
        },
        {
            title: "最近更新",
            type: "multiPageComicList",
            load: async (page) => {
                return this.loadRankList("/data/rank", 5, page);
            }
        }
    ]

    category = {
        title: "分类",
        parts: [
            {
                name: "题材",
                type: "fixed",
                categories: ["冒险", "热血", "都市", "玄幻", "悬疑", "耽美", "恋爱", "生活", "搞笑", "穿越", "修真", "后宫", "女主", "古风", "连载", "完结"],
                categoryParams: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16"],
                itemType: "category"
            }
        ],
        enableRankingPage: true
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            let res = await Network.post(this.baseUrl() + "/data/sort", this.headers(), "s=" + (param || "1") + "&p=" + (page || 1));
            if (res.status !== 200) throw "状态码: " + res.status;
            let j = JSON.parse(res.body);
            if (j.code != 200) return { comics: [], maxPage: 1 };
            return { comics: (j.data || []).map(e => this.parseJsonComic(e)), maxPage: 5 };
        },
        ranking: {
            options: ["1-精品榜", "2-人气榜", "3-推荐榜", "4-黑马榜", "5-最近更新", "6-新漫画"],
            load: async (option, page) => {
                let res = await Network.post(this.baseUrl() + "/data/rank", this.headers(), "s=" + (option || "1") + "&p=" + (page || 1));
                if (res.status !== 200) throw "状态码: " + res.status;
                let j = JSON.parse(res.body);
                if (j.code != 200) return { comics: [], maxPage: 1 };
                return { comics: (j.data || []).map(e => this.parseJsonComic(e)), maxPage: 5 };
            }
        }
    }

    search = {
        load: async (keyword, options, page) => {
            if (page > 1) return { comics: [], maxPage: 1 };
            let res = await Network.post(this.baseUrl() + "/s", this.headers(), "k=" + encodeURIComponent(keyword));
            if (res.status !== 200) throw "状态码: " + res.status;
            let j = JSON.parse(res.body);
            if (j.code != 200) return { comics: [], maxPage: 1 };
            return { comics: (j.data || []).map(e => this.parseJsonComic(e)), maxPage: 1 };
        }
    }

    comic = {
        loadInfo: async (id) => {
            let res = await Network.get(this.baseUrl() + "/" + id + "/", this.headers());
            if (res.status !== 200) throw "状态码: " + res.status;
            let doc = new HtmlDocument(res.body);

            let titleEl = doc.querySelector(".banner-title");
            let coverEl = doc.querySelector(".banner-pic");
            let authorEl = doc.querySelector(".author");
            let introEl = doc.querySelector(".introduction");

            let title = titleEl ? titleEl.text.trim() : "";
            let cover = coverEl ? (coverEl.attributes["data-src"] || coverEl.attributes["src"] || "") : "";
            let author = authorEl ? authorEl.text.trim() : "";
            let description = introEl ? introEl.text.trim() : "";

            // 页面内先给最新 20 话
            let chapters = {};
            let lis = doc.querySelectorAll(".chaplist-box ul li");
            for (let li of lis) {
                let a = li.querySelector("a");
                let href = a ? a.attributes["href"] : null;
                let m = /^\/([A-Za-z0-9]+)\/([A-Za-z0-9]+)\.html$/.exec(href || "");
                if (m) chapters[m[2]] = a.text.trim();
            }

            // 相关推荐
            let recommend = doc.querySelectorAll(".like-more .view-ul li")
                .map(e => this.parseListNode(e)).filter(c => c);

            doc.dispose();

            // 完整章节目录
            try {
                let more = await Network.post(this.baseUrl() + "/morechapter", this.headers(this.baseUrl() + "/" + id + "/"), "id=" + id);
                if (more.status === 200) {
                    let j = JSON.parse(more.body);
                    if (j.code == 200 && j.data) {
                        for (let e of j.data) chapters[e.chapterid] = e.chaptername;
                    }
                }
            } catch (e) { }

            // 站点按“最新在前”返回章节（降序），而阅读器要求数组顺序即阅读顺序
            // （升序）。反转键的插入顺序，使“下一话”指向话数更大的一章。
            // 仅当所有键都是非纯数字时反转才有意义：纯数字键会被 JS 自动按数值
            // 升序枚举，此时不应再反转。
            let _keys = Object.keys(chapters);
            let _allNumeric = _keys.length > 0 && _keys.every(k => /^\d+$/.test(k));
            if (!_allNumeric && _keys.length > 1) {
                let _asc = {};
                for (let i = _keys.length - 1; i >= 0; i--) {
                    _asc[_keys[i]] = chapters[_keys[i]];
                }
                chapters = _asc;
            }

            return new ComicDetails({
                title: title,
                subTitle: author,
                cover: cover,
                description: description,
                tags: {},
                chapters: chapters,
                isFavorite: false,
                recommend: recommend,
                url: this.baseUrl() + "/" + id + "/"
            });
        },

        loadEp: async (comicId, epId) => {
            let url = this.baseUrl() + "/" + comicId + "/" + epId + ".html";
            let res = await Network.get(url, this.headers(this.baseUrl() + "/" + comicId + "/"));
            if (res.status !== 200) throw "状态码: " + res.status;
            let images = this.decodeImages(res.body);
            if (!images.length) throw "本章没有图片";
            return { images: images };
        },

        idMatch: "[A-Za-z0-9]{6,10}",

        link: {
            domains: ["m.dumanwu1.com", "www.dumanwu1.com", "dumanwu1.com"],
            linkToId: (url) => {
                let m = /https?:\/\/[^/]+\/([A-Za-z0-9]{6,10})\//.exec(url);
                return m ? m[1] : null;
            }
        }
    }

    settings = {
        domain: {
            title: "站点域名",
            type: "input",
            validator: null,
            default: "http://m.dumanwu1.com"
        }
    }

    translation = {
        zh_CN: {
            "站点域名": "站点域名",
            "首页推荐": "首页推荐",
            "排行榜": "排行榜",
            "最近更新": "最近更新",
            "分类": "分类",
            "题材": "题材"
        }
    }
}
