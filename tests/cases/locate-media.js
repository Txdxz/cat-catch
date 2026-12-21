// 页面定位：精确匹配、滚动高亮、歧义点选、手动绑定与失效校验
'use strict';
const { launch, serve, send, html, fixture, test, sleep, until } = require('../lib/harness.js');

const LOCATOR_STATE = `(() => {
    const host = document.querySelector('cat-catch-locator');
    if (!host) { return null; }
    const root = chrome.dom.openOrClosedShadowRoot(host);
    const ring = root.querySelector('.ring');
    const badge = root.querySelector('.badge');
    const hint = root.querySelector('.hint');
    const boxNodes = [...root.querySelectorAll('.pick-box')].filter(box => getComputedStyle(box).display != 'none');
    const ringRect = ring ? ring.getBoundingClientRect() : null;
    return {
        mode: ring ? 'highlight' : (hint ? 'picker' : 'unknown'),
        ring: ring ? {
            animate: ring.classList.contains('animate'),
            inferred: ring.classList.contains('inferred'),
            rect: ringRect ? { left: ringRect.left, top: ringRect.top, width: ringRect.width, height: ringRect.height } : null,
        } : null,
        badge: badge ? badge.textContent : '',
        hint: hint ? hint.textContent : '',
        boxes: boxNodes.length,
        boxRects: boxNodes.map(box => {
            const rect = box.getBoundingClientRect();
            return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
        }),
        scrollY: window.scrollY,
    };
})()`;

function near(a, b, tolerance = 3) {
    return a && b && ['left', 'top', 'width', 'height'].every(key => Math.abs(a[key] - b[key]) <= tolerance);
}

test('页面定位与歧义点选', async (c) => {
    const site = await serve(async (req, res, url) => {
        if (url.pathname == '/direct.html') {
            return html(res, `
                <div style="height:1400px">页面顶部</div>
                <video id="victim" src="/media/C8xRandomTokenForVictim.mp4" width="320" height="180"
                    muted autoplay loop playsinline style="display:block;margin:20px"></video>
                <div style="height:1400px">页面底部</div>
                <video id="decoy" src="/media/decoy.mp4" width="320" height="180"
                    muted playsinline style="display:block;margin:20px"></video>`);
        }
        if (url.pathname == '/picker.html') {
            return html(res, `
                <video id="a" width="320" height="180" muted playsinline style="display:block;margin:12px 20px"></video>
                <video id="b" width="320" height="180" muted playsinline style="display:block;margin:12px 20px"></video>
                <video id="query" src="/media/play?id=2" width="320" height="180" muted
                    playsinline style="display:block;margin:12px 20px"></video>
                <script>
                    async function loadMse(id, file) {
                        const video = document.querySelector('#' + id);
                        const source = new MediaSource();
                        video.src = URL.createObjectURL(source);
                        const opened = new Promise(resolve => source.addEventListener('sourceopen', resolve, { once: true }));
                        const data = await fetch('/media/' + file).then(response => response.arrayBuffer());
                        await opened;
                        const buffer = source.addSourceBuffer('video/mp4; codecs="avc1.42E01E"');
                        await new Promise(resolve => {
                            buffer.addEventListener('updateend', resolve, { once: true });
                            buffer.appendBuffer(data);
                        });
                        source.endOfStream();
                    }
                    (async () => {
                        await Promise.all([loadMse('a', 'stream-a.mp4'), loadMse('b', 'stream-b.mp4')]);
                        await new Promise(resolve => setTimeout(resolve, 4000));
                        await Promise.all([
                            fetch('/media/play?id=1').then(response => response.arrayBuffer()),
                            fetch('/media/qDCm9njkpPq_CAec.mp4').then(response => response.arrayBuffer()),
                        ]);
                        window.catCatchReady = true;
                    })();
                </script>`);
        }
        if (url.pathname == '/vanish.html') {
            return html(res, `
                <div style="height:1400px">页面顶部</div>
                <video id="vanishVictim" src="/media/qVanishTokenForReuse.mp4" width="320" height="180"
                    muted autoplay loop playsinline style="display:block;margin:20px"></video>
                <script>
                    new MutationObserver((records, observer) => {
                        if (!document.querySelector('cat-catch-locator')) { return; }
                        document.querySelector('#vanishVictim').remove();
                        observer.disconnect();
                    }).observe(document.documentElement, { childList: true });
                </script>`);
        }
        if (url.pathname == '/hidden.html') {
            return html(res, `
                <video id="hiddenVictim" src="/media/qHiddenTokenNeverVisible.mp4" width="320" height="180"
                    style="display:none"></video>
                <script>fetch('/media/qHiddenTokenNeverVisible.mp4').then(response => response.arrayBuffer());</script>`);
        }
        if (url.pathname.startsWith('/media/')) {
            send(req, res, fixture('video.mp4'), 'video/mp4');
            return true;
        }
    });
    c.defer(site.close);

    const browser = await launch();
    c.defer(browser.close);

    async function readCache(tabId) {
        return browser.sw.eval(`(cacheData[${tabId}] || []).map(item => ({
            requestId: item.requestId, url: item.url, getTime: item.getTime, ext: item.ext, type: item.type
        }))`);
    }
    async function findItem(tabId, part) {
        const list = await readCache(tabId);
        return list.find(item => item.url.includes(part));
    }
    async function locateFromPopup(popup, tabId, item) {
        return popup.eval(`locateMediaOnPage(${JSON.stringify(item)}, ${tabId})`);
    }

    const directPage = await browser.open(site.origin + '/direct.html');
    const directTab = await browser.tabId('/direct.html');
    const directItem = await until(async () => await findItem(directTab, 'C8xRandomTokenForVictim'), 8000, 250);
    c.check('直接媒体已嗅探', !!directItem, await readCache(directTab));
    const popup = await browser.open(browser.url(`popup.html?tabId=${directTab}`));
    const popupReady = await until(() => popup.eval(`typeof locateMediaOnPage == 'function'`), 5000, 100);
    c.check('扩展弹窗脚本就绪', !!popupReady);

    const directResult = await locateFromPopup(popup, directTab, directItem);
    c.check('同 URL 资源精确命中', directResult?.status == 'located' && directResult?.confidence == 'exact', directResult);
    const directState = await until(async () => {
        const state = await directPage.eval(LOCATOR_STATE, await directPage.isolated(browser.extId));
        return state?.ring?.animate ? state : null;
    }, 7000, 150);
    await sleep(350);
    const alignedState = await directPage.eval(LOCATOR_STATE, await directPage.isolated(browser.extId));
    const victimRect = await directPage.eval(`(() => {
        const r = document.querySelector('#victim').getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    })()`);
    c.check('页面滚动到目标播放器',
        !!directState && alignedState.scrollY > 500 && victimRect.top >= 0 && victimRect.bottom <= 900,
        { scrollY: alignedState?.scrollY, victimRect });
    c.check('高亮框与目标元素位置一致', near(alignedState?.ring?.rect, victimRect), {
        ring: alignedState?.ring?.rect, victimRect,
    });
    c.check('精确命中使用蓝色置信样式并显示提示',
        alignedState?.ring && !alignedState.ring.inferred && /定位|Located/i.test(alignedState.badge), alignedState);
    const directRemoved = await until(async () => !(await directPage.eval(`!!document.querySelector('cat-catch-locator')`, await directPage.isolated(browser.extId))), 6000, 200);
    c.check('高亮结束后自动清理覆盖层', !!directRemoved);

    const pickerPage = await browser.open(site.origin + '/picker.html');
    const pickerTab = await browser.tabId('/picker.html');
    const pickerReady = await until(() => pickerPage.eval(`window.catCatchReady === true`), 12000, 250);
    const mystery = await until(async () => await findItem(pickerTab, 'qDCm9njkpPq_CAec'), 8000, 250);
    const mismatch = await until(async () => await findItem(pickerTab, '/media/play?id=1'), 8000, 250);
    c.check('歧义测试资源就绪', !!pickerReady && !!mystery && !!mismatch, {
        pickerReady, mystery, mismatch, cache: await readCache(pickerTab),
    });

    const mismatchResult = await locateFromPopup(popup, pickerTab, mismatch);
    c.check('同路径不同查询参数不会被误判为精确匹配',
        mismatchResult?.status == 'picking', mismatchResult);
    const pickerState = await pickerPage.eval(LOCATOR_STATE, await pickerPage.isolated(browser.extId));
    c.check('歧义时显示编号候选和操作提示',
        pickerState?.mode == 'picker' && pickerState.boxes >= 3 && !!pickerState.hint, pickerState);
    const movedBRect = await pickerPage.eval(`(() => {
        document.querySelector('#b').style.marginLeft = '72px';
        const late = document.createElement('video');
        late.id = 'late';
        late.width = 320;
        late.height = 180;
        late.muted = true;
        late.playsInline = true;
        late.style.cssText = 'display:block;margin:12px 20px';
        document.body.appendChild(late);
        const r = document.querySelector('#b').getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
    })()`);
    const syncedPicker = await until(async () => {
        const state = await pickerPage.eval(LOCATOR_STATE, await pickerPage.isolated(browser.extId));
        return state?.boxes == 4 && near(state.boxRects?.[1], movedBRect) ? state : null;
    }, 3000, 100);
    c.check('点选模式会同步新增播放器并跟随布局变化', !!syncedPicker, syncedPicker);

    await pickerPage.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    const escaped = await until(async () => !(await pickerPage.eval(`!!document.querySelector('cat-catch-locator')`, await pickerPage.isolated(browser.extId))), 1500, 100);
    c.check('Esc 可以取消点选模式', !!escaped);

    const pickResult = await locateFromPopup(popup, pickerTab, mystery);
    c.check('无足够时间证据时进入人工点选', pickResult?.status == 'picking', pickResult);
    const bRect = await pickerPage.eval(`(() => {
        const r = document.querySelector('#b').getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
    })()`);
    await pickerPage.click(bRect.left + bRect.width / 2, bRect.top + bRect.height / 2);
    const pinnedState = await until(async () => {
        const state = await pickerPage.eval(LOCATOR_STATE, await pickerPage.isolated(browser.extId));
        return state?.ring?.animate ? state : null;
    }, 3000, 100);
    await sleep(350);
    const pinnedAligned = await pickerPage.eval(LOCATOR_STATE, await pickerPage.isolated(browser.extId));
    c.check('点击目标播放器后以确定样式高亮', near(pinnedAligned?.ring?.rect, bRect) && /关联|Linked/i.test(pinnedAligned?.badge || ''), {
        ring: pinnedAligned?.ring?.rect, bRect, badge: pinnedAligned?.badge,
    });

    const pinnedResult = await locateFromPopup(popup, pickerTab, mystery);
    c.check('同一资源再次定位直接使用已绑定播放器',
        pinnedResult?.status == 'located' && pinnedResult?.confidence == 'pinned', pinnedResult);
    await sleep(350);
    const pinnedAgain = await pickerPage.eval(LOCATOR_STATE, await pickerPage.isolated(browser.extId));
    c.check('再次定位仍高亮已绑定的第二个播放器', near(pinnedAgain?.ring?.rect, bRect), {
        ring: pinnedAgain?.ring?.rect, bRect,
    });

    await pickerPage.eval(`document.querySelector('#b').poster = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='`);
    const contextProbe = await browser.sw.eval(`new Promise(resolve => {
        chrome.tabs.sendMessage(${pickerTab}, {
            Message: 'catCatchLocateMedia', phase: 'probe',
            resource: ${JSON.stringify({ ...mystery, getTime: 0 })}
        }, { frameId: 0 }, response => resolve(response || { error: chrome.runtime.lastError?.message }));
    })`);
    c.check('相同 URL 但节点上下文变化后旧绑定不再作为确定匹配',
        contextProbe?.status == 'ambiguous' && contextProbe?.confidence != 'pinned', contextProbe);

    await pickerPage.eval(`document.querySelector('#b').src = '/media/new-source.mp4'`);
    await sleep(2700);
    const staleProbe = await browser.sw.eval(`new Promise(resolve => {
        chrome.tabs.sendMessage(${pickerTab}, {
            Message: 'catCatchLocateMedia', phase: 'probe',
            resource: ${JSON.stringify({ ...mystery, getTime: 0 })}
        }, { frameId: 0 }, response => resolve(response || { error: chrome.runtime.lastError?.message }));
    })`);
    const staleResult = await locateFromPopup(popup, pickerTab, mystery);
    c.check('播放器节点被复用并更换地址后旧绑定不再作为确定匹配',
        staleProbe?.status == 'ambiguous' && staleResult?.confidence != 'pinned', { staleProbe, staleResult });

    const vanishPage = await browser.open(site.origin + '/vanish.html');
    const vanishTab = await browser.tabId('/vanish.html');
    const vanishItem = await until(async () => await findItem(vanishTab, 'qVanishTokenForReuse'), 8000, 250);
    c.check('消失测试资源已嗅探', !!vanishItem, await readCache(vanishTab));
    const vanishResult = vanishItem ? await locateFromPopup(popup, vanishTab, vanishItem) : null;
    const vanishOverlayGone = await until(async () =>
        !(await vanishPage.eval(`!!document.querySelector('cat-catch-locator')`, await vanishPage.isolated(browser.extId))),
    2000, 100);
    c.check('目标在揭示阶段消失时不报告成功并清理覆盖层',
        vanishResult?.status != 'located' && !!vanishOverlayGone, { vanishResult, vanishOverlayGone });

    const hiddenPage = await browser.open(site.origin + '/hidden.html');
    const hiddenTab = await browser.tabId('/hidden.html');
    const hiddenItem = await until(async () => await findItem(hiddenTab, 'qHiddenTokenNeverVisible'), 8000, 250);
    c.check('隐藏测试资源已嗅探', !!hiddenItem, await readCache(hiddenTab));
    const hiddenResult = hiddenItem ? await locateFromPopup(popup, hiddenTab, hiddenItem) : null;
    const hiddenOverlayGone = await until(async () =>
        !(await hiddenPage.eval(`!!document.querySelector('cat-catch-locator')`, await hiddenPage.isolated(browser.extId))),
    1500, 100);
    c.check('目标始终不可见时不报告成功且不留覆盖层',
        hiddenResult?.status != 'located' && !!hiddenOverlayGone, { hiddenResult, hiddenOverlayGone });

    c.check('测试页面没有未捕获异常',
        directPage.errors.length == 0 && pickerPage.errors.length == 0 &&
        vanishPage.errors.length == 0 && hiddenPage.errors.length == 0, {
        direct: directPage.errors.slice(0, 3), picker: pickerPage.errors.slice(0, 3),
        vanish: vanishPage.errors.slice(0, 3), hidden: hiddenPage.errors.slice(0, 3),
    });
});
