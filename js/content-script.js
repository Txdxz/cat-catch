(function () {
    var _videoObj = [];
    var _videoSrc = [];
    var _key = new Set();
    var m3u8Text = new Map();
    const locateMediaRefs = new WeakMap();
    const locateMediaActivity = new WeakMap();
    const locateMediaLabels = new WeakMap();
    const locateBindings = new Map();
    const locateInstrumented = new WeakSet();
    let locateRefCounter = 0;
    let locateUi = null;
    const locateReduceMotion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
    const LOCATE_REVEAL_TIMEOUT = 3500;
    const LOCATE_CLEANUP_DELAY = 2400;
    const LOCATE_STRONG_EVENTS = ["loadstart", "loadedmetadata", "play", "seeking", "emptied"];
    const LOCATE_ACTIVITY_EVENTS = ["timeupdate", "progress"];
    const LOCATE_EVENTS = [...LOCATE_STRONG_EVENTS, ...LOCATE_ACTIVITY_EVENTS];
    const LOCATE_STYLE = `
        :host { all: initial; }
        * { box-sizing: border-box; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
        .ring {
            --locate-color: #1a73e8;
            --locate-glow: rgb(26 115 232 / 72%);
            --locate-shadow: rgb(26 115 232 / 22%);
            position: fixed;
            display: none;
            pointer-events: none;
            border: 3px solid var(--locate-color);
            border-radius: 12px;
            opacity: 0;
            z-index: 2147483646;
            box-shadow: 0 0 0 4px var(--locate-shadow), 0 0 30px var(--locate-glow);
        }
        .ring.inferred {
            --locate-color: #f59e0b;
            --locate-glow: rgb(245 158 11 / 72%);
            --locate-shadow: rgb(245 158 11 / 24%);
        }
        .ring.animate { display: block; animation: locate-pulse 2200ms ease-out both; }
        .badge {
            position: fixed;
            display: none;
            max-width: min(420px, calc(100vw - 20px));
            padding: 6px 10px;
            border-radius: 7px;
            color: #fff;
            background: rgb(15 23 42 / 94%);
            border: 1px solid rgb(255 255 255 / 22%);
            box-shadow: 0 4px 18px rgb(0 0 0 / 35%);
            font-size: 13px;
            font-weight: 600;
            line-height: 1.25;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            pointer-events: none;
            z-index: 2147483647;
        }
        .hint {
            position: fixed;
            left: 50%;
            top: 18px;
            transform: translateX(-50%);
            max-width: min(560px, calc(100vw - 24px));
            padding: 10px 14px;
            border-radius: 9px;
            color: #fff;
            background: rgb(15 23 42 / 96%);
            border: 1px solid rgb(96 165 250 / 65%);
            box-shadow: 0 8px 28px rgb(0 0 0 / 35%);
            font-size: 14px;
            font-weight: 600;
            line-height: 1.35;
            text-align: center;
            pointer-events: none;
            z-index: 2147483647;
        }
        .pick-box {
            position: fixed;
            display: none;
            border: 2px dashed #60a5fa;
            border-radius: 9px;
            background: rgb(37 99 235 / 10%);
            box-shadow: 0 0 0 2px rgb(255 255 255 / 55%), 0 0 22px rgb(37 99 235 / 38%);
            pointer-events: none;
            z-index: 2147483645;
        }
        .pick-box .number {
            position: absolute;
            left: -2px;
            top: -2px;
            min-width: 27px;
            height: 27px;
            padding: 0 7px;
            display: flex;
            align-items: center;
            justify-content: center;
            border-radius: 8px 0 8px 0;
            background: #2563eb;
            color: #fff;
            font-size: 13px;
            font-weight: 700;
            box-shadow: 0 2px 8px rgb(0 0 0 / 30%);
        }
        @keyframes locate-pulse {
            0% { opacity: 0; transform: scale(0.97); box-shadow: 0 0 0 4px var(--locate-shadow), 0 0 10px var(--locate-glow); }
            10% { opacity: 1; transform: scale(1); }
            28% { box-shadow: 0 0 0 20px transparent, 0 0 38px var(--locate-glow); }
            46% { box-shadow: 0 0 0 4px var(--locate-shadow), 0 0 22px var(--locate-glow); }
            64% { box-shadow: 0 0 0 20px transparent, 0 0 38px var(--locate-glow); }
            82% { opacity: 1; box-shadow: 0 0 0 4px var(--locate-shadow), 0 0 22px var(--locate-glow); }
            100% { opacity: 0; box-shadow: 0 0 0 4px var(--locate-shadow), 0 0 12px var(--locate-glow); }
        }
    `;

    function locateMessage(key, fallback) {
        try {
            return chrome.i18n.getMessage(key) || fallback;
        } catch (e) {
            return fallback;
        }
    }

    function locateNow() {
        return Date.now();
    }

    function recordLocateActivity(media, type, time = locateNow()) {
        if (!media || (media.tagName != "VIDEO" && media.tagName != "AUDIO")) { return; }
        let record = locateMediaActivity.get(media);
        if (!record) {
            record = { strong: [], activity: [], lastActivityAt: 0 };
            locateMediaActivity.set(media, record);
        }
        if (LOCATE_STRONG_EVENTS.includes(type)) {
            record.strong.push({ type: type, time: time });
            if (record.strong.length > 80) {
                record.strong.splice(0, record.strong.length - 80);
            }
            return;
        }
        if (!LOCATE_ACTIVITY_EVENTS.includes(type) || time - record.lastActivityAt < 200) { return; }
        record.activity.push(time);
        record.lastActivityAt = time;
        if (record.activity.length > 120) {
            record.activity.splice(0, record.activity.length - 120);
        }
    }

    function instrumentLocateMedia(media) {
        if (!media || (media.tagName != "VIDEO" && media.tagName != "AUDIO") || locateInstrumented.has(media)) { return; }
        locateInstrumented.add(media);
        if (!locateMediaActivity.has(media)) { locateMediaActivity.set(media, { strong: [], activity: [], lastActivityAt: 0 }); }
        for (const type of LOCATE_EVENTS) {
            media.addEventListener(type, function (event) {
                recordLocateActivity(event.currentTarget, event.type, locateNow());
            }, true);
        }
    }

    function instrumentLocateNode(node) {
        if (!node || node.nodeType != Node.ELEMENT_NODE) { return; }
        if (node.matches && node.matches("video,audio")) {
            instrumentLocateMedia(node);
        }
        node.querySelectorAll && node.querySelectorAll("video,audio").forEach(instrumentLocateMedia);
    }

    try {
        if (document.documentElement) {
            instrumentLocateNode(document.documentElement);
        }
        new MutationObserver(function (records) {
            for (const record of records) {
                record.addedNodes.forEach(instrumentLocateNode);
            }
            if (locateUi && locateUi.mode == "picker") {
                locateSchedulePickerRefresh(true);
            }
        }).observe(document, { childList: true, subtree: true });
    } catch (e) { }

    function locateMediaRef(media) {
        let ref = locateMediaRefs.get(media);
        if (!ref) {
            ref = { id: `media-${++locateRefCounter}` };
            locateMediaRefs.set(media, ref);
        }
        return ref;
    }

    function locateScanMedia() {
        const result = [];
        const walk = function (root) {
            if (!root || !root.querySelectorAll) { return; }
            root.querySelectorAll("video,audio").forEach(function (media) {
                if (result.includes(media)) { return; }
                instrumentLocateMedia(media);
                locateMediaRef(media);
                result.push(media);
            });
            root.querySelectorAll("*").forEach(function (element) {
                if (element.shadowRoot) { walk(element.shadowRoot); }
            });
        };
        walk(document);
        return result;
    }

    function locateNormalizeUrl(value) {
        if (!value) { return ""; }
        try {
            const url = new URL(value, document.baseURI);
            url.hash = "";
            return url.href;
        } catch (e) {
            return String(value).split("#")[0];
        }
    }

    function locateMediaSources(media) {
        const sources = new Set();
        if (media.currentSrc) { sources.add(locateNormalizeUrl(media.currentSrc)); }
        if (media.src) { sources.add(locateNormalizeUrl(media.src)); }
        media.querySelectorAll && media.querySelectorAll("source").forEach(function (source) {
            if (source.src) { sources.add(locateNormalizeUrl(source.src)); }
        });
        sources.delete("");
        return [...sources];
    }

    function locateDirectScore(sources, target) {
        if (!target) { return 0; }
        for (const source of sources) {
            if (source === target) { return 10000; }
        }
        return 0;
    }

    function locateNearestDelta(times, resourceTime) {
        let delta = Infinity;
        for (const time of times || []) {
            const difference = time - resourceTime;
            if (difference > 1000) { continue; }
            delta = Math.min(delta, Math.abs(difference));
        }
        return delta;
    }

    function locateTimeEvidence(media, resourceTime) {
        if (!Number.isFinite(resourceTime) || resourceTime <= 0) {
            return { strongDelta: Infinity, activityDelta: Infinity };
        }
        const record = locateMediaActivity.get(media);
        const strongDelta = locateNearestDelta(record?.strong?.map(event => event.time), resourceTime);
        const activityDelta = locateNearestDelta(record?.activity, resourceTime);
        return {
            strongDelta: strongDelta <= 2500 ? strongDelta : Infinity,
            activityDelta: activityDelta <= 1200 ? activityDelta : Infinity
        };
    }

    function locateMediaIsActive(media) {
        return !media.paused && !media.ended && media.readyState >= 2 && !!locateGetPickBox(media);
    }

    function locateRectVisible(rect) {
        if (!rect || rect.width < 2 || rect.height < 2) { return false; }
        return rect.right > 0 && rect.bottom > 0 && rect.left < window.innerWidth && rect.top < window.innerHeight;
    }

    function locateRectFullyVisible(rect) {
        if (!rect) { return false; }
        return rect.left >= 0 && rect.top >= 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight;
    }

    function locateCopyRect(rect) {
        return {
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height
        };
    }

    function locateGetPickBox(media) {
        if (!media || !media.isConnected) { return null; }
        if (typeof media.checkVisibility == "function") {
            if (!media.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) { return null; }
        } else {
            const style = getComputedStyle(media);
            if (style.display == "none" || style.visibility == "hidden" || style.visibility == "collapse" || Number(style.opacity) === 0) {
                return null;
            }
        }
        const rect = media.getBoundingClientRect();
        if (rect.width < 24 || rect.height < 18) { return null; }
        return locateCopyRect(rect);
    }

    function locateGetHighlightBox(media) {
        const own = locateGetPickBox(media);
        if (own) { return own; }
        if (!media || media.tagName != "AUDIO") { return null; }
        let parent = media?.parentElement;
        for (let depth = 0; parent && depth < 7; depth++, parent = parent.parentElement) {
            const rect = parent.getBoundingClientRect();
            if (rect.width >= 60 && rect.height >= 28 &&
                rect.width <= window.innerWidth * 0.92 && rect.height <= window.innerHeight * 0.72) {
                return locateCopyRect(rect);
            }
        }
        return null;
    }

    function locateMediaLabel(media) {
        if (locateMediaLabels.has(media)) { return locateMediaLabels.get(media); }
        let container = null;
        let node = media;
        for (let depth = 0; node && depth < 9; depth++, node = node.parentElement) {
            if (node.matches?.("article,[role='article'],figure")) {
                container = node;
                break;
            }
        }
        if (!container) {
            container = media.closest?.("main,section,li") || media.parentElement;
        }
        let text = "";
        let ordinal = 0;
        if (container) {
            const heading = container.querySelector?.("h1,h2,h3,h4,[role='heading'],figcaption,[data-testid='User-Name']");
            const link = container.querySelector?.("a[href*='/status/'],a[href*='/watch'],a[href*='/video/']");
            text = (heading?.textContent || container.getAttribute?.("aria-label") || link?.textContent || "").trim().replace(/\s+/g, " ").slice(0, 80);
            const medias = [...(container.querySelectorAll?.("video,audio") || [])];
            ordinal = medias.indexOf(media) + 1;
        }
        const label = {
            text: text || (document.title || "").trim().slice(0, 80),
            ordinal: Math.max(0, ordinal)
        };
        locateMediaLabels.set(media, label);
        return label;
    }

    function locateBindingKey(resource) {
        if (resource?.requestId) { return `request:${resource.requestId}`; }
        return `url:${locateNormalizeUrl(resource?.url)}`;
    }

    function locateMediaContext(media) {
        const poster = typeof media?.poster == "string" ? media.poster.slice(0, 1024) : "";
        let container = null;
        let node = media;
        for (let depth = 0; node && depth < 9; depth++, node = node.parentElement) {
            if (node.matches?.("article,[role='article'],figure")) {
                container = node;
                break;
            }
        }
        if (!container) { container = media?.closest?.("main,section,li") || null; }
        let link = "";
        let ordinal = 0;
        if (container) {
            const anchor = container.querySelector?.("a[href*='/status/'],a[href*='/watch'],a[href*='/video/'],a[href*='/shorts/']");
            link = anchor?.href ? locateNormalizeUrl(anchor.href) : "";
            const medias = [...(container.querySelectorAll?.("video,audio") || [])];
            ordinal = medias.indexOf(media) + 1;
        }
        return `poster:${poster}|link:${link}|ordinal:${ordinal}`;
    }

    function locateMediaSignature(media) {
        return `${media.tagName}|${locateMediaSources(media).sort().join("|")}|${locateMediaContext(media)}`;
    }

    function locateCandidate(item) {
        const box = locateGetPickBox(item.el);
        return {
            mediaKey: item.key,
            score: item.score,
            delta: Number.isFinite(item.delta) ? item.delta : -1,
            label: locateMediaLabel(item.el).text,
            visible: !!box && locateRectVisible(box)
        };
    }

    function locateProbe(resource) {
        const all = locateScanMedia();
        const described = all.map(function (media) {
            return {
                el: media,
                key: locateMediaRef(media).id,
                sources: locateMediaSources(media),
                score: 0,
                delta: Infinity,
                strongDelta: Infinity,
                activityDelta: Infinity
            };
        });
        const bindingKey = locateBindingKey(resource);
        const binding = locateBindings.get(bindingKey);
        if (binding) {
            const media = binding.el;
            if (media && media.isConnected && all.includes(media) &&
                binding.signature == locateMediaSignature(media)) {
                return {
                    status: "matched",
                    confidence: "pinned",
                    mediaKey: locateMediaRef(media).id,
                    score: 20000,
                    mediaCount: all.length
                };
            }
            locateBindings.delete(bindingKey);
        }
        if (!all.length) {
            return { status: "not_found", mediaCount: 0 };
        }

        const target = locateNormalizeUrl(resource?.url);
        let bestDirect = 0;
        let directMatches = [];
        for (const item of described) {
            const match = locateDirectScore(item.sources, target);
            if (!match) { continue; }
            if (match > bestDirect) {
                bestDirect = match;
                directMatches = [item];
            } else if (match == bestDirect) {
                directMatches.push(item);
            }
        }
        if (directMatches.length == 1) {
            return {
                status: "matched",
                confidence: "exact",
                mediaKey: directMatches[0].key,
                score: bestDirect,
                mediaCount: all.length
            };
        }
        if (directMatches.length > 1) {
            return {
                status: "ambiguous",
                score: bestDirect,
                mediaCount: all.length,
                candidates: directMatches.map(item => ({
                    ...locateCandidate(item),
                    score: bestDirect
                }))
            };
        }

        const resourceTime = Number(resource?.getTime);
        for (const item of described) {
            const evidence = locateTimeEvidence(item.el, resourceTime);
            item.strongDelta = evidence.strongDelta;
            item.activityDelta = evidence.activityDelta;
            item.delta = Math.min(item.strongDelta, item.activityDelta);
            item.score = item.strongDelta < Infinity
                ? 2000 - item.strongDelta
                : item.activityDelta < Infinity ? 1000 - item.activityDelta : 0;
        }
        const strongMatches = described
            .filter(item => item.strongDelta < Infinity)
            .sort((a, b) => a.strongDelta - b.strongDelta);
        if (strongMatches.length) {
            const best = strongMatches[0];
            const otherActivity = described
                .filter(item => item !== best && item.activityDelta < Infinity)
                .sort((a, b) => a.activityDelta - b.activityDelta)[0];
            const uniqueStrong = strongMatches.length == 1 &&
                (best.strongDelta <= 300 || !otherActivity || best.activityDelta <= 300);
            const separatedStrong = strongMatches.length > 1 &&
                best.strongDelta <= 800 &&
                strongMatches[1].strongDelta - best.strongDelta >= 800;
            if (uniqueStrong || separatedStrong) {
                return {
                    status: "matched",
                    confidence: "inferred",
                    mediaKey: best.key,
                    score: best.score,
                    mediaCount: all.length
                };
            }
            return {
                status: "ambiguous",
                score: best.score,
                mediaCount: all.length,
                candidates: strongMatches.concat(
                    described.filter(item => !strongMatches.includes(item))
                        .sort((a, b) => b.score - a.score)
                ).slice(0, 12).map(locateCandidate)
            };
        }

        const activityMatches = described
            .filter(item => item.activityDelta < Infinity)
            .sort((a, b) => a.activityDelta - b.activityDelta);
        if (activityMatches.length) {
            const activeMatches = activityMatches.filter(item => locateMediaIsActive(item.el));
            if (activityMatches.length == 1 || activeMatches.length == 1) {
                const best = activeMatches.length == 1 ? activeMatches[0] : activityMatches[0];
                return {
                    status: "matched",
                    confidence: "inferred",
                    mediaKey: best.key,
                    score: best.score,
                    mediaCount: all.length
                };
            }
        }
        return {
            status: "ambiguous",
            score: strongMatches[0]?.score || activityMatches[0]?.score || 0,
            mediaCount: all.length,
            candidates: described
                .sort((a, b) => (b.score - a.score) || (a.delta - b.delta))
                .slice(0, 12)
                .map(locateCandidate)
        };
    }

    function locateFindMediaByKey(mediaKey) {
        for (const media of locateScanMedia()) {
            if (locateMediaRef(media).id == mediaKey) { return media; }
        }
        return null;
    }

    function locateEnsureUi() {
        if (locateUi?.host?.isConnected) { return locateUi; }
        const host = document.createElement("cat-catch-locator");
        host.style.cssText = "all:initial !important;display:block !important;position:fixed !important;inset:0 !important;width:100vw !important;height:100vh !important;margin:0 !important;padding:0 !important;border:0 !important;background:transparent !important;pointer-events:none !important;z-index:2147483647 !important;";
        const root = host.attachShadow({ mode: "closed" });
        const style = document.createElement("style");
        style.textContent = LOCATE_STYLE;
        root.appendChild(style);
        document.documentElement.appendChild(host);
        return { host, root };
    }

    function locateClearUi() {
        if (!locateUi) { return; }
        const state = locateUi;
        locateUi = null;
        if (state.animationFrame) { cancelAnimationFrame(state.animationFrame); }
        if (state.timer) { clearTimeout(state.timer); }
        for (const cleanup of state.cleanups || []) {
            try { cleanup(); } catch (e) { }
        }
        state.host?.remove();
        if (typeof state.onClear == "function") { state.onClear(); }
    }

    function locateSetBox(element, rect) {
        element.style.left = `${rect.left}px`;
        element.style.top = `${rect.top}px`;
        element.style.width = `${rect.width}px`;
        element.style.height = `${rect.height}px`;
    }

    function locateSetBadge(badge, rect, text) {
        badge.textContent = text;
        let top = rect.top - 34;
        if (top < 8) { top = rect.top + 10; }
        let left = rect.left;
        badge.style.display = "block";
        badge.style.left = `${Math.max(8, Math.min(left, window.innerWidth - 260))}px`;
        badge.style.top = `${Math.max(8, top)}px`;
    }

    function locateScrollIntoView(media) {
        try {
            media.scrollIntoView({
                behavior: locateReduceMotion.matches ? "auto" : "smooth",
                block: "center",
                inline: "center"
            });
        } catch (e) { }
    }

    function locateHighlight(media, confidence) {
        if (!media || !media.isConnected) { return Promise.resolve(false); }
        locateClearUi();
        if (!media.isConnected) { return Promise.resolve(false); }
        const initialBox = locateGetHighlightBox(media);
        if (!initialBox) { return Promise.resolve(false); }
        return new Promise(function (resolve) {
            const ui = locateEnsureUi();
            const ring = document.createElement("div");
            ring.className = `ring${confidence == "inferred" ? " inferred" : ""}`;
            const badge = document.createElement("div");
            badge.className = "badge";
            ui.root.append(ring, badge);
            const confidenceText = confidence == "pinned"
                ? locateMessage("locatedBound", "Linked and highlighted the selected video")
                : confidence == "inferred"
                    ? locateMessage("locatedInferred", "Located (inferred match)")
                    : locateMessage("locatedMedia", "Located on page");
            badge.textContent = `cat-catch · ${confidenceText}`;
            let settled = false;
            let startedAt = 0;
            const state = {
                mode: "highlight",
                host: ui.host,
                root: ui.root,
                media: media,
                ring: ring,
                badge: badge,
                animationFrame: 0,
                timer: 0,
                cleanups: [],
                onClear: function () {
                    if (settled) { return; }
                    settled = true;
                    resolve(false);
                }
            };
            locateUi = state;
            if (!locateRectFullyVisible(initialBox)) {
                locateScrollIntoView(media);
            }
            const begunAt = performance.now();
            const start = function (now, box) {
                if (startedAt) { return; }
                startedAt = now;
                locateSetBox(ring, box);
                locateSetBadge(badge, box, badge.textContent);
                ring.classList.add("animate");
                if (state.timer) {
                    clearTimeout(state.timer);
                    state.timer = 0;
                }
                state.timer = setTimeout(function () {
                    if (locateUi === state) { locateClearUi(); }
                }, LOCATE_CLEANUP_DELAY);
                settled = true;
                resolve(true);
            };
            const tick = function (now) {
                if (locateUi !== state) { return; }
                if (!media.isConnected) {
                    locateClearUi();
                    return;
                }
                const box = locateGetHighlightBox(media);
                if (box && locateRectVisible(box)) {
                    locateSetBox(ring, box);
                    const ready = !startedAt && (
                        locateRectFullyVisible(box) ||
                        (box.height > window.innerHeight * 0.85 && now - begunAt > 700)
                    );
                    if (ready) {
                        start(now, box);
                    } else if (startedAt) {
                        locateSetBadge(badge, box, badge.textContent);
                    }
                }
                if (startedAt && now - startedAt > 2350) {
                    locateClearUi();
                    return;
                }
                state.animationFrame = requestAnimationFrame(tick);
            };
            state.timer = setTimeout(function () {
                if (locateUi === state && !startedAt) { locateClearUi(); }
            }, LOCATE_REVEAL_TIMEOUT);
            if (locateReduceMotion.matches) {
                ring.style.animationDuration = "1500ms";
            }
            state.animationFrame = requestAnimationFrame(tick);
        });
    }

    function locateRefreshPicker() {
        if (!locateUi || locateUi.mode != "picker") { return; }
        for (const entry of locateUi.entries) {
            const box = locateGetPickBox(entry.media);
            if (!box || !locateRectVisible(box)) {
                entry.node.style.display = "none";
                continue;
            }
            entry.node.style.display = "block";
            locateSetBox(entry.node, box);
        }
    }

    function locateSchedulePickerRefresh(rescan = false) {
        const state = locateUi;
        if (!state || state.mode != "picker") { return; }
        if (rescan) { state.pickerScanQueued = true; }
        if (state.animationFrame) { return; }
        state.animationFrame = requestAnimationFrame(function () {
            if (locateUi !== state || state.mode != "picker") { return; }
            state.animationFrame = 0;
            if (state.pickerScanQueued) {
                state.pickerScanQueued = false;
                state.sync();
            }
            locateRefreshPicker();
        });
    }

    function locateSyncPicker() {
        locateSchedulePickerRefresh(true);
    }

    function locateStartPicker(resource) {
        const all = locateScanMedia();
        const hasVisibleMedia = all.some(media => locateGetPickBox(media));
        locateClearUi();
        if (!hasVisibleMedia) {
            return { status: "not_found", mediaCount: all.length };
        }
        const ui = locateEnsureUi();
        const hint = document.createElement("div");
        hint.className = "hint";
        hint.textContent = locateMessage("locateSelectHint", "Click the target video on the page. Press Esc to cancel.");
        ui.root.appendChild(hint);
        const state = {
            mode: "picker",
            host: ui.host,
            root: ui.root,
            resource: resource,
            bindingKey: locateBindingKey(resource),
            entries: [],
            nextNumber: 1,
            pickerScanQueued: false,
            resizeObserver: null,
            layoutObserver: null,
            animationFrame: 0,
            timer: 0,
            cleanups: []
        };
        const addEntry = function (media) {
            const box = locateGetPickBox(media);
            const node = document.createElement("div");
            node.className = "pick-box";
            const number = document.createElement("span");
            number.className = "number";
            number.textContent = String(state.nextNumber++);
            node.appendChild(number);
            if (box) {
                locateSetBox(node, box);
            } else {
                node.style.display = "none";
            }
            ui.root.appendChild(node);
            const entry = { media: media, node: node };
            state.entries.push(entry);
            state.resizeObserver?.observe(media);
            return entry;
        };
        state.sync = function () {
            const current = locateScanMedia();
            const currentSet = new Set(current);
            state.entries = state.entries.filter(function (entry) {
                if (entry.media.isConnected && currentSet.has(entry.media)) { return true; }
                state.resizeObserver?.unobserve(entry.media);
                entry.node.remove();
                return false;
            });
            const known = new Set(state.entries.map(entry => entry.media));
            current.forEach(function (media) {
                if (!known.has(media)) { addEntry(media); }
            });
        };
        if (typeof ResizeObserver == "function") {
            state.resizeObserver = new ResizeObserver(function () {
                locateSchedulePickerRefresh(false);
            });
            state.resizeObserver.observe(document.documentElement);
            if (document.body) { state.resizeObserver.observe(document.body); }
        }
        if (typeof MutationObserver == "function") {
            state.layoutObserver = new MutationObserver(function () {
                locateSchedulePickerRefresh(false);
            });
            state.layoutObserver.observe(document.documentElement || document, {
                subtree: true,
                attributes: true,
                characterData: true
            });
        }
        all.forEach(addEntry);
        const refresh = function () {
            if (locateUi === state) { locateSchedulePickerRefresh(false); }
        };
        window.addEventListener("scroll", refresh, true);
        window.addEventListener("resize", refresh);
        state.cleanups.push(function () {
            window.removeEventListener("scroll", refresh, true);
            window.removeEventListener("resize", refresh);
        });
        const choose = function (media) {
            if (!media || locateUi !== state) { return; }
            locateBindings.set(state.bindingKey, {
                el: media,
                mediaKey: locateMediaRef(media).id,
                signature: locateMediaSignature(media),
                boundAt: locateNow()
            });
            locateClearUi();
            locateHighlight(media, "pinned").catch(function () { });
        };
        const findMediaAtPoint = function (clientX, clientY) {
            let found = null;
            let area = Infinity;
            for (const entry of state.entries) {
                const box = locateGetPickBox(entry.media);
                if (!box || !locateRectVisible(box)) { continue; }
                if (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) { continue; }
                const size = box.width * box.height;
                if (size < area) {
                    area = size;
                    found = entry.media;
                }
            }
            return found;
        };
        const onClick = function (event) {
            const media = findMediaAtPoint(event.clientX, event.clientY);
            if (!media) { return; }
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            choose(media);
        };
        const onKeyDown = function (event) {
            if (event.key == "Escape") {
                event.preventDefault();
                event.stopPropagation();
                locateClearUi();
            }
        };
        document.addEventListener("click", onClick, true);
        document.addEventListener("keydown", onKeyDown, true);
        state.cleanups.push(function () {
            document.removeEventListener("click", onClick, true);
            document.removeEventListener("keydown", onKeyDown, true);
            state.resizeObserver?.disconnect();
            state.layoutObserver?.disconnect();
        });
        locateUi = state;
        locateRefreshPicker();
        return { status: "picking", count: state.entries.length };
    }

    function handleLocateMessage(Message, sendResponse) {
        const resource = Message.resource || {};
        if (Message.phase == "probe") {
            sendResponse(locateProbe(resource));
            return true;
        }
        if (Message.phase == "commit") {
            const media = locateFindMediaByKey(Message.mediaKey);
            if (!media) {
                sendResponse({ status: "not_found", mediaCount: locateScanMedia().length });
                return true;
            }
            const confidence = Message.confidence || "inferred";
            locateHighlight(media, confidence).then(function (located) {
                if (!located) {
                    sendResponse({ status: "not_found", mediaCount: locateScanMedia().length });
                    return;
                }
                sendResponse({
                    status: "located",
                    confidence: confidence,
                    mediaKey: Message.mediaKey
                });
            }).catch(function () {
                sendResponse({ status: "unavailable" });
            });
            return true;
        }
        if (Message.phase == "pick") {
            sendResponse(locateStartPicker(resource));
            return true;
        }
        sendResponse({ status: "not_found" });
        return true;
    }

    chrome.runtime.onMessage.addListener(function (Message, sender, sendResponse) {
        if (chrome.runtime.lastError) { return; }
        if (Message.Message == "catCatchLocateMedia") {
            return handleLocateMessage(Message, sendResponse);
        }
        // 获取页面视频对象
        if (Message.Message == "getVideoState") {
            let videoObj = [];
            let videoSrc = [];
            document.querySelectorAll("video, audio").forEach(function (video) {
                if (video.currentSrc != "" && video.currentSrc != undefined) {
                    videoObj.push(video);
                    videoSrc.push(video.currentSrc);
                }
            });
            const iframe = document.querySelectorAll("iframe");
            if (iframe.length > 0) {
                iframe.forEach(function (iframe) {
                    if (iframe.contentDocument == null) { return true; }
                    iframe.contentDocument.querySelectorAll("video, audio").forEach(function (video) {
                        if (video.currentSrc != "" && video.currentSrc != undefined) {
                            videoObj.push(video);
                            videoSrc.push(video.currentSrc);
                        }
                    });
                });
            }
            if (videoObj.length > 0) {
                if (videoObj.length !== _videoObj.length || videoSrc.toString() !== _videoSrc.toString()) {
                    _videoSrc = videoSrc;
                    _videoObj = videoObj;
                }
                Message.index = Message.index == -1 ? 0 : Message.index;
                const video = videoObj[Message.index];
                const timePCT = video.currentTime / video.duration * 100;
                sendResponse({
                    time: timePCT,
                    currentTime: video.currentTime,
                    duration: video.duration,
                    volume: video.volume,
                    count: _videoObj.length,
                    src: _videoSrc,
                    paused: video.paused,
                    loop: video.loop,
                    speed: video.playbackRate,
                    muted: video.muted,
                    pip: video.ownerDocument.pictureInPictureElement === video,
                    // 只有音轨的 video (浏览器直接打开音频文件时用的就是 video) 也按音频处理
                    type: video.tagName == "AUDIO" || (video.readyState >= 1 && !video.videoWidth && !video.videoHeight) ? "audio" : "video",
                    videoStatus: videoObj.map(v => v.paused ? 1 : 0)
                });
                return true;
            }
            sendResponse({ count: 0 });
            return true;
        }
        // 速度控制
        if (Message.Message == "speed") {
            if (_videoObj[Message.index]?.playbackRate !== undefined) {
                _videoObj[Message.index].playbackRate = Message.speed;
            }
            return true;
        }
        // 画中画
        if (Message.Message == "pip") {
            if (document.pictureInPictureElement) {
                try { document.exitPictureInPicture(); } catch (e) { return true; }
                sendResponse({ state: false });
                return true;
            }
            try { _videoObj[Message.index].requestPictureInPicture(); } catch (e) { return true; }
            sendResponse({ state: true });
            return true;
        }
        // 全屏
        if (Message.Message == "fullScreen") {
            if (document.fullscreenElement) {
                try { document.exitFullscreen(); } catch (e) { return true; }
                sendResponse({ state: false });
                return true;
            }
            setTimeout(function () {
                try { _videoObj[Message.index].requestFullscreen(); } catch (e) { return true; }
            }, 500);
            sendResponse({ state: true });
            return true;
        }
        // 播放
        if (Message.Message == "play") {
            _videoObj[Message.index]?.play();
            return true;
        }
        // 暂停
        if (Message.Message == "pause") {
            _videoObj[Message.index]?.pause();
            return true;
        }
        // 循环播放
        if (Message.Message == "loop") {
            if (_videoObj[Message.index]?.loop !== undefined) {
                _videoObj[Message.index].loop = Message.action;
            }
            return true;
        }
        // 设置音量
        if (Message.Message == "setVolume") {
            if (_videoObj[Message.index]?.volume !== undefined) {
                _videoObj[Message.index].volume = Message.volume;
            }
            sendResponse("ok");
            return true;
        }
        // 静音
        if (Message.Message == "muted") {
            if (_videoObj[Message.index]?.muted !== undefined) {
                _videoObj[Message.index].muted = Message.action;
            }
            return true;
        }
        // 设置视频进度
        if (Message.Message == "setTime") {
            if (_videoObj[Message.index]?.currentTime !== undefined && _videoObj[Message.index]?.duration !== undefined) {
                _videoObj[Message.index].currentTime = Message.time * _videoObj[Message.index].duration / 100;
            }
            sendResponse("ok");
            return true;
        }
        // 截图视频图片
        if (Message.Message == "screenshot") {
            try {
                let video = _videoObj[Message.index];
                let canvas = document.createElement("canvas");
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
                let link = document.createElement("a");
                link.href = canvas.toDataURL("image/jpeg");
                link.download = `${location.hostname}-${secToTime(video.currentTime)}.jpg`;
                link.click();
                canvas = null;
                link = null;
                sendResponse("ok");
                return true;
            } catch (e) { console.log(e); return true; }
        }
        if (Message.Message == "getKey") {
            sendResponse(Array.from(_key));
            return true;
        }
        if (Message.Message == "ffmpeg") {
            if (!Message.files) {
                window.postMessage(Message);
                sendResponse("ok");
                return true;
            }
            Message.quantity ??= Message.files.length;
            for (let item of Message.files) {
                const data = { ...Message, ...item };
                data.type = item.type ?? "video";
                if (data.data instanceof Blob) {
                    window.postMessage(data);
                } else {
                    fetch(data.data)
                        .then(response => response.blob())
                        .then(blob => {
                            data.data = blob;
                            window.postMessage(data);
                        });
                }
            }
            sendResponse("ok");
            return true;
        }
        if (Message.Message == "getPage") {
            if (Message.find) {
                const DOM = document.querySelector(Message.find);
                DOM ? sendResponse(DOM.innerHTML) : sendResponse("");
                return true;
            }
            sendResponse(document.documentElement.outerHTML);
            return true;
        }
        if (Message.Message == "getM3u8Text") {
            if (Message.url && m3u8Text.has(Message.url)) {
                sendResponse(m3u8Text.get(Message.url));
                return true;
            }
            sendResponse("");
            return true;
        }
        if (Message.Message == "getM3u8Cache") {
            fetch(Message.url, { method: "GET", cache: "force-cache" })
                .then(response => response.text())
                .then(text => sendResponse({ success: true, data: text }))
                .catch(() => sendResponse({ success: false, error: "Failed to fetch" }));
            return true;
        }
    });

    // Heart Beat
    var Port;
    function connect() {
        Port = chrome.runtime.connect(chrome.runtime.id, { name: "HeartBeat" });
        Port.postMessage("HeartBeat");
        Port.onMessage.addListener(function (message, Port) { return true; });
        Port.onDisconnect.addListener(connect);
    }
    connect();

    function secToTime(sec) {
        let time = "";
        let hour = Math.floor(sec / 3600);
        let min = Math.floor((sec % 3600) / 60);
        sec = Math.floor(sec % 60);
        if (hour > 0) { time = hour + "'"; }
        if (min < 10) { time += "0"; }
        time += min + "'";
        if (sec < 10) { time += "0"; }
        time += sec;
        return time;
    }
    const isFirefox = navigator.userAgent.includes('Firefox');
    const sendAddMedia = (data) => {
        chrome.runtime.sendMessage({
            Message: "addMedia",
            url: data.url,
            href: data.href ?? location.href,
            extraExt: data.ext,
            mime: data.mime,
            requestHeaders: { referer: data.referer },
            requestId: data.requestId
        });
    };
    window.addEventListener("message", (event) => {
        const action = ["catCatchAddMedia", "catCatchAddKey", "catCatchFFmpeg", "catCatchFFmpegResult", "catCatchCloseScript", "catCatchUmp"];
        if (!event.data || !event.data.action || event.origin !== window.location.origin || !action.includes(event.data.action)) { return; }
        event.stopPropagation();
        event.stopImmediatePropagation();

        if (event.data.action == "catCatchAddMedia") {
            if (!event.data.url) { return; }

            /*
             * firefox 不允许直接下载跨域blob内容
             * fetch获取文本内容并缓存到m3u8Text中，供 m3u8.html调用获取。
             */
            if (event.data.url.startsWith("blob:") && isFirefox) {
                fetch(event.data.url)
                    .then(response => response.text())
                    .then(text => {
                        m3u8Text.set(event.data.url, text);
                        sendAddMedia(event.data);
                    });
                return;
            }
            sendAddMedia(event.data);
        }
        // 页面内解码 UMP 得到的轨道 (catch-script/ump.js) 交给后台登记到资源列表
        if (event.data.action == "catCatchUmp") {
            if (!event.data.key) { return; }
            chrome.runtime.sendMessage({ ...event.data, Message: "umpMedia", action: undefined });
            return;
        }
        if (event.data.action == "catCatchAddKey") {
            let key = event.data.key;
            if (key instanceof ArrayBuffer || key instanceof Array) {
                key = ArrayToBase64(key);
            }
            if (_key.has(key)) { return; }
            _key.add(key);
            chrome.runtime.sendMessage({
                Message: "send2local",
                action: "addKey",
                data: key,
            });
            chrome.runtime.sendMessage({
                Message: "popupAddKey",
                data: key,
                url: event.data.url,
            });
        }
        if (event.data.action == "catCatchFFmpeg") {
            if (!event.data.use ||
                !event.data.files ||
                !(event.data.files instanceof Array) ||
                event.data.files.length == 0
            ) { return; }
            event.data.title = event.data.title ?? document.title ?? new Date().getTime().toString();
            event.data.title = event.data.title.replaceAll('"', "").replaceAll("'", "").replaceAll(" ", "");
            let data = {
                Message: event.data.action,
                action: event.data.use,
                files: event.data.files,
                url: event.data.href ?? event.source.location.href,
            };
            data = { ...event.data, ...data };
            chrome.runtime.sendMessage(data);
        }
        if (event.data.action == "catCatchFFmpegResult") {
            if (!event.data.state || !event.data.tabId) { return; }
            chrome.runtime.sendMessage({ Message: "catCatchFFmpegResult", ...event.data });
        }
        if (event.data.action == "catCatchCloseScript") {
            if (!event.data.script || !event.isTrusted) { return; }
            chrome.runtime.sendMessage({ Message: "closeScript", ...event.data });
        }

    }, { capture: true });

    function ArrayToBase64(data) {
        try {
            let bytes = new Uint8Array(data);
            let binary = "";
            for (let i = 0; i < bytes.byteLength; i++) {
                binary += String.fromCharCode(bytes[i]);
            }
            if (typeof _btoa == "function") {
                return _btoa(binary);
            }
            return btoa(binary);
        } catch (e) {
            return false;
        }
    }
})();
