/**
 * 小于10的数字前面加0
 * @param {Number} date 
 * @returns {String|Number}
 */
function appendZero(date) {
    return parseInt(date) < 10 ? `0${date}` : date;
}

/**
 * 秒转格式化成时间
 * @param {Number} sec 
 * @returns {String}
 */
function secToTime(sec) {
    let hour = (sec / 3600) | 0;
    let min = ((sec % 3600) / 60) | 0;
    sec = (sec % 60) | 0;
    let time = hour > 0 ? hour + ":" : "";
    time += min.toString().padStart(2, '0') + ":";
    time += sec.toString().padStart(2, '0');
    return time;
}

/**
* 格式化比特率
* @param {Number} bps 比特率
* @return {String} 格式化后的比特率字符串
*/
function formatBitrate(bps) {
    if (bps >= 1000 * 1000) {
        return (bps / 1000 / 1000).toFixed(2) + ' Mbps';
    }
    return (bps / 1000).toFixed(2) + ' kbps';
}

/**
 * 字节转换成大小
 * @param {Number} byte 大小
 * @returns {String} 格式化后的文件大小
 */
function byteToSize(byte) {
    if (!byte || byte < 1024) { return 0; }
    if (byte < 1024 * 1024) {
        return (byte / 1024).toFixed(1) + "KB";
    } else if (byte < 1024 * 1024 * 1024) {
        return (byte / 1024 / 1024).toFixed(1) + "MB";
    } else {
        return (byte / 1024 / 1024 / 1024).toFixed(1) + "GB";
    }
}

/**
 * Firefox download API 无法下载 data URL
 * @param {String} url 
 * @param {String} fileName 文件名
 */
function downloadDataURL(url, fileName) {
    let link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    link = null;
}

/**
 * 判断变量是否为空
 * @param {Object|String} obj 判断的变量
 * @returns {Boolean}
 */
function isEmpty(obj) {
    return (typeof obj == "undefined" ||
        obj == null ||
        obj == "" ||
        obj == " ")
}

/**
 * 转义 HTML 来自网页 / 清单 / 响应头的文字 拼进 HTML 之前使用
 * @param {String} text
 * @returns {String}
 */
function escapeHtml(text) {
    return String(text ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

/**
 * 修改请求头
 * @param {Object} data 请求头数据
 * @param {Function} callback 
 */
function setRequestHeaders(data = {}, callback = undefined) {
    chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1] });
    chrome.tabs.getCurrent(function (tabs) {
        const rules = { removeRuleIds: [tabs ? tabs.id : 1] };
        if (Object.keys(data).length) {
            rules.addRules = [{
                "id": tabs ? tabs.id : 1,
                "priority": tabs ? tabs.id : 1,
                "action": {
                    "type": "modifyHeaders",
                    "requestHeaders": Object.keys(data).map(key => ({ header: key, operation: "set", value: data[key] }))
                },
                "condition": {
                    "resourceTypes": ["xmlhttprequest", "media", "image"],
                }
            }];
            if (tabs) {
                rules.addRules[0].condition.tabIds = [tabs.id];
            } else {
                // initiatorDomains 只支持 chrome 101+ firefox 113+
                if (G.version < 101 || (G.isFirefox && G.version < 113)) {
                    callback && callback();
                    return;
                }
                const domain = G.isFirefox
                    ? new URL(chrome.runtime.getURL("")).hostname
                    : chrome.runtime.id;
                rules.addRules[0].condition.initiatorDomains = [domain];
            }
        }
        chrome.declarativeNetRequest.updateSessionRules(rules, function () {
            callback && callback();
        });
    });
}

/**
 * 指定标签页修改 urlFilter请求头
 * @param {Object} data 需要修改请求头的对象数组
 * @param {*} callBack 回调函数
 * @param {*} tabId 需要修改的tabId
 */
function setHeaders(data, callBack, tabId = -1) {
    if (tabId == -1) {
        tabId = G.tabId;
    }
    const rules = { removeRuleIds: [], addRules: [] };
    if (!Array.isArray(data)) {
        data = [data];
    }
    for (let item of data) {
        if (!item.requestHeaders) { continue; }
        const rule = {
            "id": getRuleId(item.requestId),
            "action": {
                "type": "modifyHeaders",
                "requestHeaders": Object.keys(item.requestHeaders).map(key => ({ header: key, operation: "set", value: item.requestHeaders[key] }))
            },
            "condition": {
                "resourceTypes": ["xmlhttprequest", "media", "image"],
                "tabIds": [tabId],
                "urlFilter": item.url
            }
        }
        if (item.cookie) {
            rule.action.requestHeaders.push({ header: "Cookie", operation: "set", value: item.cookie });
        }
        rules.removeRuleIds.push(getRuleId(item.requestId));
        rules.addRules.push(rule);
    }
    // 规则设置失败也要继续 否则后面的下载不会开始
    try {
        chrome.declarativeNetRequest.updateSessionRules(rules, () => {
            chrome.runtime.lastError && console.log(chrome.runtime.lastError);
            callBack && callBack();
        });
    } catch (e) {
        console.log(e);
        callBack && callBack();
    }
}
/**
 * 资源的 requestId 对应的规则编号
 * 规则编号必须是 32 位以内的正整数 requestId 不一定是 (深度搜索等加入的资源用的是 13 位的时间戳 还有带后缀的)
 * @param {String} requestId
 * @returns {Number}
 */
function getRuleId(requestId) {
    const id = Number(requestId);
    if (Number.isInteger(id) && id >= 1 && id <= 2147483647) { return id; }
    let hash = 0;
    for (const char of String(requestId)) {
        hash = (hash * 31 + char.charCodeAt(0)) % 2147483647;
    }
    return hash + 1;
}

/**
 * 等待全局变量G初始化完成
 * @param {Function} callback 
 * @param {Number} sec
 */
function awaitG(callback, sec = 0) {
    const timer = setInterval(() => {
        if (G.initSyncComplete && G.initLocalComplete) {
            clearInterval(timer);
            callback();
        }
    }, sec);
}



/**
 * 从url中获取文件名
 * @param {String} url 
 * @returns {String} 文件名
 */
function getUrlFileName(url) {
    let pathname = new URL(url).pathname;
    let filename = pathname.split("/").pop();
    return filename ? filename : "NULL";
}

/**
 * 解析json字符串 尝试修复键名没有双引号 解析错误返回默认值
 * @param {string} str json字符串
 * @param {object} error 解析错误返回的默认值
 * @param {number} attempt 尝试修复次数
 * @returns {object} 返回解析后的对象
 */
function JSONparse(str, error = {}, attempt = 0) {
    if (!str) { return error; }
    try {
        return JSON.parse(str);
    } catch (e) {
        if (attempt === 0) {
            // 第一次解析失败，修正字符串后递归调用
            reJSONparse.lastIndex = 0;
            const fixedStr = str.replace(reJSONparse, '$1"$2"$3');
            return JSONparse(fixedStr, error, ++attempt);
        } else {
            // 第二次解析仍然失败，返回 error 对象
            return error;
        }
    }
}

/**
 * ArrayBuffer转Blob 大于2G的做切割
 * @param {ArrayBuffer|Uint8Array} buffer 原始数据
 * @param {Object} options Blob配置
 * @returns {Blob} 返回Blob对象
 */
function ArrayBufferToBlob(buffer, options = {}) {
    if (buffer instanceof Blob) {
        return buffer;
    }
    if (buffer instanceof Uint8Array) {
        buffer = buffer.buffer;
    }
    if (!buffer.byteLength) {
        return new Blob();
    }
    if (!(buffer instanceof ArrayBuffer)) {
        return new Blob();
    }
    if (buffer.byteLength >= 2 * 1024 * 1024 * 1024) {
        const MAX_CHUNK_SIZE = 1024 * 1024 * 1024;
        let offset = 0;
        const blobs = [];
        while (offset < buffer.byteLength) {
            const chunkSize = Math.min(MAX_CHUNK_SIZE, buffer.byteLength - offset);
            const chunk = buffer.slice(offset, offset + chunkSize);
            blobs.push(new Blob([chunk]));
            offset += chunkSize;
        }
        return new Blob(blobs, options);
    }
    return new Blob([buffer], options);
}

/**
 * 替换掉文件名中的特殊字符 包含路径
 * @param {String} str 需要处理的文本
 * @param {String} text 需要替换的文本
 * @returns {String} 返回替换后的字符串
 */
function stringModify(str, text) {
    if (!str) { return str; }
    str = filterFileName(str, text);
    str = str.replace(/[\\/]/g, function (match) {
        return text || {
            '\\': '&bsol;',
            '/': '&sol;'
        }[match];
    });
    return str;
}
/**
 * 资源的文件名 先解码 再替换不能用的字符
 * 顺序反过来的话 编码过的字符会原样进到名字里 (%3C 变成 < 显示时被当成标签)
 * @param {String} name
 * @returns {String}
 */
function decodeName(name) {
    return stringModify(normalizeMediaName(name));
}

const CP1252_UNICODE_TO_BYTE = {
    0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
    0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
    0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
    0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
    0x017E: 0x9E, 0x0178: 0x9F
};

/**
 * 修复 UTF-8 被错误按 Latin-1 / Windows-1252 解码后的乱码
 * 只在每个字符都能还原成字节且严格通过 UTF-8 解码时替换 避免误伤正常文件名
 * @param {String} text
 * @returns {String}
 */
function restoreUtf8Mojibake(text) {
    if (!text || typeof text !== "string") { return text; }
    if (!/[^\x00-\x7f]/.test(text)) { return text; }
    const bytes = [];
    for (const char of text) {
        const code = char.codePointAt(0);
        if (code <= 0xFF) {
            bytes.push(code);
        } else if (CP1252_UNICODE_TO_BYTE[code] !== undefined) {
            bytes.push(CP1252_UNICODE_TO_BYTE[code]);
        } else {
            return text;
        }
    }
    try {
        const decoded = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
        return decoded && decoded !== text ? decoded : text;
    } catch (e) {
        return text;
    }
}

/**
 * 统一解码媒体名称中的百分号编码和常见乱码 返回纯文本
 * @param {String} value
 * @returns {String}
 */
function normalizeMediaName(value) {
    if (typeof value !== "string") { return ""; }
    let text = value.trim();
    if (!text) { return ""; }
    if (/%[0-9a-f]{2}/i.test(text)) {
        try { text = decodeURIComponent(text); } catch (e) { }
    }
    text = restoreUtf8Mojibake(text);
    return text.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
}

/**
 * 解析 Content-Disposition 中的文件名 支持 RFC 5987 filename*
 * @param {String} value
 * @returns {String}
 */
function parseContentDisposition(value) {
    if (typeof value !== "string" || !value) { return ""; }
    const parts = [];
    let start = 0;
    let quoted = false;
    let escaped = false;
    for (let i = 0; i < value.length; i++) {
        const char = value[i];
        if (escaped) {
            escaped = false;
            continue;
        }
        if (char === "\\" && quoted) {
            escaped = true;
        } else if (char === '"') {
            quoted = !quoted;
        } else if (char === ";" && !quoted) {
            parts.push(value.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(value.slice(start));

    const params = new Map();
    for (const part of parts.slice(1)) {
        const index = part.indexOf("=");
        if (index < 1) { continue; }
        const key = part.slice(0, index).trim().toLowerCase();
        let param = part.slice(index + 1).trim();
        if (param.startsWith('"') && param.endsWith('"')) {
            param = param.slice(1, -1).replace(/\\(.)/g, "$1");
        }
        params.set(key, param);
    }

    const extended = params.get("filename*");
    if (extended) {
        const match = /^([^']*)'[^']*'(.*)$/.exec(extended);
        const charset = (match?.[1] || "utf-8").trim() || "utf-8";
        const encoded = match ? match[2] : extended;
        try {
            const bytes = [];
            for (let i = 0; i < encoded.length; i++) {
                if (encoded[i] === "%" && /^[0-9a-f]{2}$/i.test(encoded.slice(i + 1, i + 3))) {
                    bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
                    i += 2;
                } else {
                    bytes.push(encoded.charCodeAt(i) & 0xFF);
                }
            }
            const decoded = new TextDecoder(charset, { fatal: false }).decode(Uint8Array.from(bytes));
            if (decoded) {
                return normalizeMediaName(decoded).split(/[\\/]/).pop().trim();
            }
        } catch (e) {
            try {
                return normalizeMediaName(decodeURIComponent(encoded)).split(/[\\/]/).pop().trim();
            } catch (err) { }
        }
    }

    const fallback = params.get("filename");
    return fallback ? normalizeMediaName(fallback).split(/[\\/]/).pop().trim() : "";
}

/**
 * 从 URL 查询参数中提取明确提供了可读标题的资源名
 * @param {String} url
 * @returns {String}
 */
function getReadableQueryName(url) {
    try {
        const params = new URL(url).searchParams;
        const keys = ["filename", "file_name", "name", "title", "video_name", "media_name"];
        for (const key of keys) {
            const value = normalizeMediaName(params.get(key) || "");
            if (value.length < 2 || value.length > 160) { continue; }
            if (!isOpaqueMediaName(value)) { return value; }
        }
    } catch (e) { }
    return "";
}

/**
 * 判断名称是否只是哈希、UUID、随机串或 CDN 通用名 没有足够语义供用户识别
 * @param {String} name
 * @param {String} ext
 * @returns {Boolean}
 */
function isOpaqueMediaName(name, ext = "") {
    let text = normalizeMediaName(name).split(/[?#]/)[0].trim();
    if (!text) { return true; }
    const suffix = ext ? `.${String(ext).toLowerCase()}` : "";
    if (suffix && text.toLowerCase().endsWith(suffix)) {
        text = text.slice(0, -suffix.length);
    } else {
        const lastDot = text.lastIndexOf(".");
        if (lastDot > 0) { text = text.slice(0, lastDot); }
    }
    text = text.trim();
    if (!text) { return true; }
    if (/^(?:index|playlist|master|manifest|chunk|segment|seg|init|frag|part)(?:[._ -]?(?:\d+|video|audio))?$/i.test(text)) {
        return true;
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text)) {
        return true;
    }
    const compact = text.replace(/[_\-\s.]+/g, "");
    if (/^\d{4,}$/.test(compact) || /^[0-9a-f]{16,}$/i.test(compact)) { return true; }
    if (compact.length >= 11 && /^[A-Za-z0-9_-]+$/.test(text)) {
        const words = text.split(/[_\-\s.]+/)
            .flatMap(part => part.split(/(?<=[a-z0-9])(?=[A-Z])/))
            .filter(word => /^[A-Z]?[a-z]{2,}(?:\d+)?$/.test(word));
        const wordChars = words.reduce((total, word) => total + word.length, 0);
        if (words.length >= 2 && wordChars >= compact.length * 0.72) { return false; }
        const uniqueRatio = new Set(compact).size / compact.length;
        const hasUpper = /[A-Z]/.test(compact);
        const hasLower = /[a-z]/.test(compact);
        const hasDigit = /\d/.test(compact);
        let caseChanges = 0;
        let lastCase;
        for (const char of compact) {
            if (!/[A-Za-z]/.test(char)) { continue; }
            const upper = char == char.toUpperCase();
            if (lastCase !== undefined && upper !== lastCase) { caseChanges++; }
            lastCase = upper;
        }
        if (hasUpper && hasLower && hasDigit &&
            uniqueRatio >= 0.78 && caseChanges >= 4) {
            return true;
        }
        if (hasUpper && hasLower && hasDigit && /[_-]/.test(text) &&
            uniqueRatio >= 0.9 && caseChanges >= 2) {
            return true;
        }
        if (hasUpper && hasLower && !hasDigit &&
            uniqueRatio >= 0.78 && caseChanges >= 6) {
            return true;
        }
    }
    return false;
}

/**
 * 判断资源是否为 HLS / DASH 的媒体分片
 * @param {Object} data
 * @returns {Boolean}
 */
function isMediaFragment(data) {
    return ["ts", "m4s", "m4f"].includes(String(data?.ext || "").toLowerCase());
}

/**
 * 判断资源是否可以定位到页面中的播放器
 * @param {Object} data
 * @returns {Boolean}
 */
function isLocatorMediaData(data) {
    const ext = String(data?.ext || "").toLowerCase();
    const type = String(data?.type || "").toLowerCase();
    if (type.startsWith("video/") || type.startsWith("audio/") || type == "media") {
        return true;
    }
    if (ext == "m3u8" || ext == "m3u" || ext == "mpd") { return true; }
    return [
        "mp4", "webm", "flv", "mov", "mkv", "mpeg", "avi", "wmv", "ogv", "ts", "m4s", "m4f", "3gp",
        "mp3", "wav", "m4a", "aac", "ogg", "opus", "weba", "flac"
    ].includes(ext);
}

/**
 * 获取用于展示的媒体类型名称
 * @param {Object} data
 * @returns {String}
 */
function getMediaKindLabel(data) {
    const ext = String(data?.ext || "").toLowerCase();
    const type = String(data?.type || "").toLowerCase();
    if (ext === "m3u8" || ext === "m3u" || type.includes("mpegurl")) { return "M3U8"; }
    if (ext === "mpd" || type.includes("dash+xml")) { return "MPD"; }
    if (type.startsWith("audio/") || ["mp3", "wav", "m4a", "aac", "ogg", "opus", "weba", "flac"].includes(ext)) {
        return typeof i18n === "function" ? (i18n("audio") || "Audio") : "Audio";
    }
    if (type.startsWith("video/") || ["mp4", "webm", "flv", "mov", "mkv", "ts", "m4s", "m4f", "mpeg", "avi", "wmv", "ogv"].includes(ext)) {
        return typeof i18n === "function" ? (i18n("video") || "Video") : "Video";
    }
    return ext ? ext.toUpperCase() : (typeof i18n === "function" ? (i18n("media") || "Media") : "Media");
}

/**
 * 生成面向用户的资源名称
 * 有可读真名时保留真名 哈希/随机/通用文件名则回退到"页面标题 · 类型 #序号"
 * @param {Object} data
 * @param {Number} index 从 1 开始的资源序号
 * @returns {{text: String, opaque: Boolean, rawName: String}}
 */
function getMediaDisplayName(data, index = 0) {
    const rawName = normalizeMediaName(data?.rawName || data?.name || "");
    if (rawName && !isOpaqueMediaName(rawName, data?.ext)) {
        return { text: rawName, opaque: false, rawName };
    }
    const pageTitle = normalizeMediaName(data?._title || data?.title || "").replace(/^NULL$/i, "");
    const shortTitle = pageTitle.length > 28 ? `${pageTitle.slice(0, 26)}…` : pageTitle;
    const fallbackTitle = shortTitle || (typeof i18n === "function" ? (i18n("media") || "Media") : "Media");
    const ordinal = Number.isInteger(index) && index > 0 ? ` #${index}` : "";
    return {
        text: `${fallbackTitle} · ${getMediaKindLabel(data)}${ordinal}`,
        opaque: true,
        rawName: rawName || `${getMediaKindLabel(data)}${ordinal}`.trim()
    };
}

/**
 * 汇总资源可搜索文本 供列表过滤匹配可读名称、原始文件名、页面标题和 URL
 * @param {Object} data
 * @returns {String}
 */
function getMediaSearchText(data) {
    return [
        data?.rawName,
        data?.name,
        data?.displayName,
        data?._title,
        data?.title,
        data?.url,
        data?.type,
        data?.ext
    ].filter(Boolean).join("\n");
}

/**
 * 请求后台在当前标签页中定位资源并高亮对应播放器
 * @param {Object} data 资源对象
 * @param {Number} tabId 目标标签页
 * @returns {Promise<Object>}
 */
function locateMediaOnPage(data, tabId = data?.tabId ?? G.tabId) {
    return new Promise(function (resolve) {
        chrome.runtime.sendMessage({
            Message: "locateMedia",
            tabId: tabId,
            requestId: data?.requestId,
            url: data?.url,
            getTime: data?.getTime,
            frameId: data?.frameId,
            ext: data?.ext,
            type: data?.type
        }, function (result) {
            if (chrome.runtime.lastError) {
                resolve({ status: "unavailable", message: chrome.runtime.lastError.message });
                return;
            }
            resolve(result || { status: "not_found" });
        });
    });
}

/**
 * 替换掉文件名中的特殊字符 不包含路径
 * @param {String} str 需要处理的文本
 * @param {String} text 需要替换的文本
 * @returns {String} 返回替换后的字符串
 */
function filterFileName(str, text) {
    if (!str) { return str; }
    reFilterFileName.lastIndex = 0;
    str = str.replaceAll(/\u200B/g, "").replaceAll(/\u200C/g, "").replaceAll(/\u200D/g, "");
    str = str.replace(reFilterFileName, function (match) {
        return text || {
            '<': '&lt;',
            '>': '&gt;',
            ':': '&colon;',
            '"': '&quot;',
            '|': '&vert;',
            '?': '&quest;',
            '*': '&ast;',
            '~': '_'
        }[match];
    });

    // 前后不能是 “.”
    if (str.endsWith(".")) {
        str = str + "catCatch";
    }
    if (str.startsWith(".")) {
        str = "catCatch" + str;
    }
    return str;
}

/**
 * 展平嵌套对象的函数
 * @param {Object} obj 参数对象
 * @param {String} prefix 前缀
 * @returns 嵌套对象扁平化
 */
function flattenObject(obj, prefix = '') {
    let result = {};
    for (const key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            const value = obj[key];
            const newKey = prefix ? `${prefix}[${key}]` : key;
            if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
                // 递归处理嵌套对象
                Object.assign(result, flattenObject(value, newKey));
            } else {
                // 处理基本类型和数组
                result[newKey] = value;
            }
        }
    }
    return result;
}

/**
 * 核心发送请求逻辑 (公共函数)
 * @param {Object|String} postData 最终组装好要发送的 Payload 数据
 * @param {Object} templateContext 用于替换 URL 和 Header 模板的上下文变量 (包含 tabId, action 等)
 */
function executeCoreRequest(postData, templateContext) {
    return new Promise((resolve, reject) => {
        const option = { method: G.send2localMethod };

        try {
            // 1. 处理 URL 模板并检查合法性
            let send2localURL = templates(G.send2localURL, templateContext);
            send2localURL = new URL(send2localURL);

            // 2. 处理 GET 请求的参数拼接
            if (option.method === 'GET') {
                const flattenedObj = flattenObject(postData);
                const urlParams = new URLSearchParams(flattenedObj);
                send2localURL.search = send2localURL.search
                    ? `${send2localURL.search}&${urlParams}`
                    : `?${urlParams}`;
            }
            // 3. 处理非 GET 请求的不同 Content-Type
            else {
                const contentType = {
                    0: 'application/json;charset=utf-8',
                    1: 'multipart/form-data',
                    2: 'application/x-www-form-urlencoded',
                    3: 'text/plain'
                }[G.send2localType];

                option.headers = { 'Content-Type': contentType };

                switch (contentType) {
                    case 'application/json;charset=utf-8':
                        option.body = JSON.stringify(postData);
                        break;
                    case 'multipart/form-data':
                        const formData = new FormData();
                        const flattened = flattenObject(postData);
                        Object.entries(flattened).forEach(([key, value]) => {
                            formData.append(key, value);
                        });
                        option.body = formData;
                        delete option.headers['Content-Type']; // 让浏览器自动生成 boundary
                        break;
                    case 'application/x-www-form-urlencoded':
                        const flattenedObj = flattenObject(postData);
                        const urlParams = new URLSearchParams(flattenedObj);
                        option.body = urlParams.toString();
                        break;
                    case 'text/plain':
                        option.body = typeof postData === 'object'
                            ? JSON.stringify(postData)
                            : String(postData);
                        break;
                    default:
                        option.body = JSON.stringify(postData);
                        break;
                }
            }

            // 4. 处理自定义 Headers
            if (G.send2localHeaders) {
                let customHeaders = templates(G.send2localHeaders, templateContext);
                customHeaders = JSONparse(customHeaders);
                if (!option.headers) { option.headers = {}; }
                for (let key in customHeaders) {
                    option.headers[key] = customHeaders[key];
                }
            }
            // 5. 发起请求
            fetch(send2localURL.toString(), option)
                .then(response => resolve(response))
                .catch(error => reject(error));

        } catch (e) {
            reject(e);
        }
    });
}

/**
 * 发送单条数据到本地
 * @param {String} action 发送类型
 * @param {Object|String} data 发送的数据
 * @param {Number} tabId 发送数据的标签页ID
 */
function send2local(action, data, tabId = 0) {
    let body = G.send2localBody;

    // 处理 addKey 请求 或 字符串数据
    if (action === 'addKey' || typeof data === 'string') {
        body = G.send2localBody.replaceAll('${data}', `"${data}"`);
        data = { tabId: tabId };
    }
    data.action = action;
    let postData = templates(body, data);
    postData = JSONparse(postData, { action, data, tabId });
    return executeCoreRequest(postData, data);
}

/**
 * 批量发送对象数组到本地 (一次性发送)
 * @param {String} action 发送类型
 * @param {Array} arrayData 发送的对象数组 (例: [{id: 1}, {id: 2}])
 * @param {Number} tabId 发送数据的标签页ID
 */
function send2localArray(action, arrayData, tabId = 0) {
    if (!Array.isArray(arrayData)) {
        arrayData = [arrayData];
    }

    const results = [];
    arrayData.forEach((item, index) => {
        results.push(templates("${data}", { ...item, action, index, tabId }));
    });
    let body = G.send2localBody.replaceAll('${data}', `[${results.join(",")}]`);
    let postData = templates(body, { action, tabId });
    postData = JSONparse(postData, arrayData[0]);
    return executeCoreRequest(postData, { action, tabId });
}

function isDamnUrl(url) {
    for (let key in G.damnUrl) {
        G.damnUrl[key].lastIndex = 0;
        if (G.damnUrl[key].test(url)) {
            return true;
        }
    }
    return false;
}

/**
 * 判断url是否在屏蔽网址中
 * @param {String} url 
 * @returns {Boolean}
 */
function isLockUrl(url) {
    for (let key in G.blockUrl) {
        if (!G.blockUrl[key].state) { continue; }
        G.blockUrl[key].url.lastIndex = 0;
        if (G.blockUrl[key].url.test(url)) {
            return true;
        }
    }
    return false;
}

/**
 * 关闭标签页 如果tabId为0 则关闭当前标签
 * 当前只有一个标签页面 创建新标签页 再关闭
 * @param {Number|Array} tabId 
 */
function closeTab(tabId = 0) {
    chrome.tabs.query({}, async function (tabs) {
        if (tabs.length === 1) {
            await chrome.tabs.create({ url: 'chrome://newtab' });
            tabId ? chrome.tabs.remove(tabId) : window.close();
        } else {
            tabId ? chrome.tabs.remove(tabId) : window.close();
        }
    });
}

/**
 * 打开解析器
 * @param {Object} data 资源对象
 * @param {Object} options 选项
 */
function openParser(data, options = {}) {
    chrome.tabs.get(G.tabId, function (tab) {
        const url = `/${data.parsing ? data.parsing : "m3u8"}.html?${new URLSearchParams({
            url: data.url,
            title: data.title,
            filename: data.downFileName,
            tabid: data.tabId == -1 ? G.tabId : data.tabId,
            initiator: data.initiator,
            requestHeaders: data.requestHeaders ? JSON.stringify(data.requestHeaders) : undefined,
            ...Object.fromEntries(Object.entries(options).map(([key, value]) => [key, typeof value === 'boolean' ? (value ? 1 : 0) : value])),
        })}`
        chrome.tabs.create({
            url: url,
            index: tab.index + 1,
            active: G.isMobile || !options.autoDown
        });
    });
}
/**
 * 加载CSS样式
 */
function loadCSS() {
    if (G.isMobile) {
        const mobileCssLink = document.createElement('link');
        mobileCssLink.rel = 'stylesheet';
        mobileCssLink.type = 'text/css';
        mobileCssLink.href = 'css/mobile.css';
        document.head.appendChild(mobileCssLink);
    }
    const styleElement = document.createElement('style');
    styleElement.textContent = G.css;
    document.head.appendChild(styleElement);
}

/**
 * 修建数据 不发送不必要的数据
 * @param {Object} originalData 原始数据
 * @returns {Object} 返回处理后的数据
 */
function trimData(originalData) {
    const data = { ...originalData };
    // 不发送HTML内容
    data.html = undefined;
    data.panelHeading = undefined;
    data.urlPanel = undefined;
    data.urlPanelShow = undefined;
    return data;
}

/**
 * 获取文件大小
 * @param {String} url 
 * @returns {Promise<number>} 文件大小（字节）
 * 先尝试使用 HEAD 请求获取 Content-Length，如果失败则使用 GET+ Range 请求并解析 Content-Range 来获取大小
 */
function getRemoteFileSize(url) {
    return fetch(url, { method: "HEAD" })
        .then(function (res) {
            const size = parseInt(res.headers.get("content-length"), 10);
            if (size && !isNaN(size)) return size;
            throw new Error("HEAD no content-length");
        })
        .catch(function () {
            return fetch(url, {
                method: "GET",
                headers: {
                    Range: "bytes=0-0"
                }
            }).then(function (res) {
                const contentRange = res.headers.get("content-range");
                if (contentRange) {
                    const match = contentRange.match(/\/(\d+)$/);
                    if (match) {
                        const size = parseInt(match[1], 10);
                        if (size && !isNaN(size)) return size;
                    }
                }
                const size = parseInt(res.headers.get("content-length"), 10);
                if (size && !isNaN(size)) return size;
                throw new Error("GET range no size");
            });
        });
}

/**
 * 劫持 JSON.stringify，使得对象上不可枚举的 downFileName 属性也能被序列化
 */
const JSONStringify = JSON.stringify;
JSON.stringify = function (value, replacer, space) {
    const includeDownFileName = (obj) => {
        if (obj === null || typeof obj !== 'object') {
            return obj;
        }
        if (!('downFileName' in obj)) {
            return obj;
        }
        const downFileName = obj.downFileName;
        return { ...obj, downFileName: downFileName };
    }
    if (Array.isArray(value)) {
        value = value.map(function (item) {
            return includeDownFileName(item);
        });
    }
    else {
        value = includeDownFileName(value);
    }
    return JSONStringify(value, replacer, space);
};

/**
 * 过滤不安全的HTML标签和属性
 * @param {String} htmlStr html字符串
 * @returns {String} 处理后的安全HTML字符串
 */
function sanitizeHtmlString(htmlStr) {
    if (typeof htmlStr !== 'string') return '';
    return htmlStr
        // 移除 <script>...</script> 标签及其中内容
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
        // 移除所有 on* 事件属性（如 onclick="...", onerror='...'）
        .replace(/\s+on[a-z]+\s*=\s*(['"][^'"]*['"]|[^\s>]+)/gi, '')
        // 移除 href 或 src 属性中的 javascript: 协议
        .replace(/(href|src)\s*=\s*(['"])\s*javascript:[^'"]*\2/gi, '$1="#"');
}
