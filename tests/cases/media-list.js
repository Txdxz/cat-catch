// 资源名称回退、分片过滤、搜索与定位入口的界面行为
'use strict';
const { launch, serve, send, fixture, test, sleep, until } = require('../lib/harness.js');

const POPUP_ROWS = `(() => [...document.querySelectorAll('#mediaList .panel')].map(panel => ({
    url: panel.querySelector('.url a')?.getAttribute('href') || '',
    name: panel.querySelector('.name')?.textContent || '',
    autoName: !!panel.querySelector('.name.autoName'),
    title: panel.querySelector('.name')?.getAttribute('title') || '',
    locate: !!panel.querySelector('.locate'),
    visible: getComputedStyle(panel).display != 'none',
    checked: !!panel.querySelector('.DownCheck')?.checked,
})))()`;

const PREVIEW_ITEMS = `(() => [...document.querySelectorAll('#file-container .file-item')].map(item => ({
    name: item.querySelector('.file-name')?.textContent || '',
    locate: !!item.querySelector('.locate'),
})))()`;

test('媒体名称与分片过滤界面', async (c) => {
    const site = await serve(async (req, res, url) => {
        if (url.pathname == '/list.html') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`<!doctype html><html><head><meta charset="utf-8"><title>资源列表页</title></head><body style="margin:0">
                <script>
                    (async () => {
                        const urls = [
                            '/media/V6KIATQD1bhcKEkG.m3u8',
                            '/media/P0cSflF3ZwkdLpi.m4s',
                            '/media/first/readable-good-name.mp4',
                            '/media/second/readable-good-name.mp4',
                            '/media/550e8400-e29b-41d4-a716-446655440000?filename=%E6%97%85%E8%A1%8C.mp4',
                            '/media/qDCm9njkpPq_CAec.m3u8?filename=wrong.mp4',
                            '/media/550e8400-e29b-41d4-a716-446655440001',
                            '/media/holiday.mp4',
                        ];
                        await Promise.all(urls.map(url => fetch(url).then(response => response.arrayBuffer())));
                        window.catCatchReady = true;
                    })();
                </script></body></html>`);
            return true;
        }
        if (url.pathname == '/media/550e8400-e29b-41d4-a716-446655440001') {
            send(req, res, fixture('video.mp4'), 'video/mp4', {
                'Content-Disposition': `attachment; filename*=UTF-8''%E6%B5%8B%E8%AF%95%E8%A7%86%E9%A2%91.mp4`,
            });
            return true;
        }
        if (url.pathname.endsWith('.m3u8')) {
            send(req, res, Buffer.from('#EXTM3U\n#EXT-X-ENDLIST\n'), 'application/vnd.apple.mpegurl');
            return true;
        }
        if (url.pathname.endsWith('.m4s')) {
            send(req, res, Buffer.from('m4s-test-data'), 'video/iso.segment');
            return true;
        }
        if (url.pathname.startsWith('/media/')) {
            send(req, res, fixture('video.mp4'), 'video/mp4');
            return true;
        }
    });
    c.defer(site.close);

    const browser = await launch();
    c.defer(browser.close);
    const page = await browser.open(site.origin + '/list.html');
    const tabId = await browser.tabId('/list.html');
    const ready = await until(() => page.eval(`window.catCatchReady === true`), 10000, 200);
    c.check('列表测试资源下载完成', !!ready);

    const cached = await until(async () => {
        const list = await browser.sw.eval(`(cacheData[${tabId}] || []).map(item => ({
            name: item.name, rawName: item.rawName, ext: item.ext, url: item.url, nameSource: item.nameSource
        }))`);
        return list.length >= 8 ? list : null;
    }, 8000, 200);
    c.check('查询参数名称恢复且不改写 HLS 扩展名',
        cached?.some(item => item.name == '旅行.mp4' && item.ext == 'mp4') &&
        cached?.some(item => item.name == 'wrong.m3u8' && item.ext == 'm3u8'), cached);
    c.check('Content-Disposition 中文名称恢复',
        cached?.some(item => item.name == '测试视频.mp4' && item.ext == 'mp4' && item.nameSource == 'content-disposition'), cached);

    await browser.sw.eval(`cacheData[${tabId}].push({
        name: 'info.json', rawName: 'info.json', url: 'https://example.test/info.json', size: 12,
        ext: 'json', type: 'application/json', tabId: ${tabId}, frameId: 0, isRegex: true,
        requestId: 'synthetic-json', getTime: Date.now(), title: '资源列表页', webUrl: '${site.origin}/list.html'
    })`);

    const popup = await browser.open(browser.url(`popup.html?tabId=${tabId}`));
    const rows = await until(async () => {
        const list = await popup.eval(POPUP_ROWS);
        return list.length >= 9 ? list : null;
    }, 8000, 200);
    c.check('Popup 渲染全部资源', !!rows && rows.length == 9, rows);
    const rowFor = (path) => rows?.find(row => row.url.includes(path));

    const m3u8Row = rowFor('V6KIATQD1bhcKEkG.m3u8');
    const m4sRow = rowFor('P0cSflF3ZwkdLpi.m4s');
    const travelRow = rowFor('550e8400-e29b-41d4-a716-446655440000');
    const wrongRow = rowFor('qDCm9njkpPq_CAec.m3u8');
    const dispositionRow = rowFor('550e8400-e29b-41d4-a716-446655440001');
    const jsonRow = rowFor('info.json');
    c.check('随机名显示页面标题 + 类型回退并保留原文提示',
        m3u8Row?.autoName && m3u8Row.name.includes('资源列表页') && m3u8Row.name.includes('M3U8') &&
        m3u8Row.title.includes('V6KIATQD1bhcKEkG.m3u8') && m3u8Row.title.includes('/media/V6KIATQD1bhcKEkG.m3u8'),
        m3u8Row);
    c.check('可读恢复名称正常展示',
        travelRow?.name == '旅行.mp4' && dispositionRow?.name == '测试视频.mp4' &&
        wrongRow?.name == 'wrong.m3u8' && !travelRow.autoName && !dispositionRow.autoName && !wrongRow.autoName, {
        travelRow, dispositionRow, wrongRow,
    });
    c.check('默认隐藏分片且不勾选', m4sRow && !m4sRow.visible && !m4sRow.checked, m4sRow);
    c.check('定位入口仅出现在媒体资源',
        m3u8Row?.locate && m4sRow?.locate && !jsonRow?.locate, { m3u8Row, m4sRow, jsonRow });

    await popup.eval(`document.querySelector('#filter-hideFragments').click()`);
    await sleep(150);
    let currentRows = await popup.eval(POPUP_ROWS);
    c.check('取消隐藏分片后分片出现并被勾选',
        currentRows.find(row => row.url.includes('P0cSflF3ZwkdLpi.m4s'))?.visible &&
        currentRows.find(row => row.url.includes('P0cSflF3ZwkdLpi.m4s'))?.checked, currentRows);

    await popup.eval(`[...document.querySelectorAll('#mediaList .panel')]
        .find(panel => panel.querySelector('.url a')?.href.includes('V6KIATQD1bhcKEkG'))
        .querySelector('.DownCheck').click()`);
    await popup.eval(`document.querySelector('#filter-hideFragments').click()`);
    await sleep(100);
    await popup.eval(`document.querySelector('#filter-hideFragments').click()`);
    await sleep(100);
    currentRows = await popup.eval(POPUP_ROWS);
    c.check('切换分片显示不会重新勾选用户取消的项',
        currentRows.find(row => row.url.includes('V6KIATQD1bhcKEkG'))?.checked === false,
        currentRows.find(row => row.url.includes('V6KIATQD1bhcKEkG')));

    await popup.eval(`document.querySelector('#filter-duplicateFilenames').click()`);
    await sleep(100);
    currentRows = await popup.eval(POPUP_ROWS);
    c.check('删除重复文件名只保留一项',
        currentRows.filter(row => row.url.includes('readable-good-name.mp4') && row.visible).length == 1, currentRows);
    await popup.eval(`document.querySelector('#filter-hideFragments').click()`);
    await sleep(100);
    await popup.eval(`document.querySelector('#filter-hideFragments').click()`);
    await sleep(100);
    currentRows = await popup.eval(POPUP_ROWS);
    c.check('切换分片显示不会让重复文件复活',
        currentRows.filter(row => row.url.includes('readable-good-name.mp4') && row.visible).length == 1, currentRows);

    await popup.eval(`jQuery('#regularText').val('V6KIATQD').trigger(jQuery.Event('keypress', { keyCode: 13, which: 13 }))`);
    await sleep(100);
    currentRows = await popup.eval(POPUP_ROWS);
    c.check('正则搜索可匹配原始 URL 并只显示命中项',
        currentRows.filter(row => row.visible).length == 1 &&
        currentRows.find(row => row.visible)?.url.includes('V6KIATQD1bhcKEkG'), currentRows);
    await popup.eval(`document.querySelector('#filter-hideFragments').click()`);
    await sleep(100);
    await popup.eval(`document.querySelector('#filter-hideFragments').click()`);
    await sleep(100);
    currentRows = await popup.eval(POPUP_ROWS);
    c.check('切换分片显示不会绕过当前搜索条件',
        currentRows.filter(row => row.visible).length == 1 &&
        currentRows.find(row => row.visible)?.url.includes('V6KIATQD1bhcKEkG'), currentRows);

    await popup.eval(`jQuery('#regularText').val('').trigger(jQuery.Event('keypress', { keyCode: 13, which: 13 }))`);
    await sleep(100);
    currentRows = await popup.eval(POPUP_ROWS);
    c.check('清空搜索后恢复筛选结果但保持重复与分片状态',
        currentRows.find(row => row.url.includes('P0cSflF3ZwkdLpi.m4s'))?.visible &&
        currentRows.find(row => row.url.includes('P0cSflF3ZwkdLpi.m4s'))?.checked &&
        currentRows.filter(row => row.url.includes('readable-good-name.mp4') && row.visible).length == 1,
        currentRows);

    await popup.eval(`document.querySelector('#filter-hideFragments').click()`);
    await sleep(100);
    await popup.eval(`document.querySelector('#AllSelect').click()`);
    await sleep(100);
    currentRows = await popup.eval(POPUP_ROWS);
    c.check('全选不会重新勾选隐藏的分片',
        !currentRows.find(row => row.url.includes('P0cSflF3ZwkdLpi.m4s'))?.checked &&
        !currentRows.find(row => row.url.includes('P0cSflF3ZwkdLpi.m4s'))?.visible, currentRows);

    const preview = await browser.open(browser.url(`preview.html?tabId=${tabId}`));
    const previewItems = await until(async () => {
        const items = await preview.eval(PREVIEW_ITEMS);
        return items.length ? items : null;
    }, 8000, 200);
    c.check('Preview 默认隐藏分片并仅为媒体显示定位入口',
        previewItems?.length == 8 &&
        previewItems.every(item => !item.name.includes('视频 #2')) &&
        previewItems.filter(item => item.locate).length == 7,
        previewItems);
    await preview.eval(`document.querySelector('#hideFragments').click()`);
    await until(async () => (await preview.eval(PREVIEW_ITEMS)).length == 9, 3000, 150);
    const previewAll = await preview.eval(PREVIEW_ITEMS);
    c.check('Preview 取消隐藏后分片出现且可定位',
        previewAll.length == 9 && previewAll.filter(item => item.locate).length == 8, previewAll);
    c.check('测试页面没有未捕获异常', page.errors.length == 0 && preview.errors.length == 0, {
        page: page.errors.slice(0, 3), preview: preview.errors.slice(0, 3),
    });
});
