// 媒体名称恢复与可读回退（纯函数，不启动浏览器）
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('../lib/harness.js');

const source = fs.readFileSync(path.join(__dirname, '..', '..', 'js', 'function.js'), 'utf8');
const messages = { video: '视频', audio: '音频', media: '媒体' };
const context = {
    console,
    URL,
    TextDecoder,
    TextEncoder,
    Uint8Array,
    Blob,
    ArrayBuffer,
    i18n: key => messages[key] || key,
};
vm.createContext(context);
vm.runInContext(source, context);

test('媒体名称恢复与可读回退', async (c) => {
    c.check('百分号编码名称', context.normalizeMediaName('%E6%B5%8B%E8%AF%95%E8%A7%86%E9%A2%91.mp4') == '测试视频.mp4');
    c.check('UTF-8 中文乱码恢复', context.restoreUtf8Mojibake('æµ‹è¯•è§†é¢‘.mp4') == '测试视频.mp4',
        context.restoreUtf8Mojibake('æµ‹è¯•è§†é¢‘.mp4'));
    c.check('UTF-8 标点与 emoji 乱码恢复',
        context.restoreUtf8Mojibake('â€œvideoâ€\x9d.mp4') == '“video”.mp4' &&
        context.restoreUtf8Mojibake('ðŸŽ¬ movie.mp4') == '🎬 movie.mp4');
    c.check('正常拉丁字符不被误改',
        context.restoreUtf8Mojibake('café.mp4') == 'café.mp4' &&
        context.restoreUtf8Mojibake('测试视频.mp4') == '测试视频.mp4');

    c.check('RFC 5987 中文附件名',
        context.parseContentDisposition(`attachment; filename="fallback.mp4"; filename*=UTF-8''%E6%B5%8B%E8%AF%95.mp4`) == '测试.mp4');
    c.check('RFC 5987 Latin-1 附件名',
        context.parseContentDisposition(`attachment; filename*=iso-8859-1''caf%E9.mp4`) == 'café.mp4');
    c.check('带引号和分号的附件名',
        context.parseContentDisposition(`attachment; filename="a;\\"b\\".mp4"`) == 'a;"b".mp4');
    c.check('附件名拒绝路径穿越',
        context.parseContentDisposition(`attachment; filename="../../secret.mp4"`) == 'secret.mp4' &&
        context.parseContentDisposition(`attachment; filename*=UTF-8''..%2F..%2Fsecret.mp4`) == 'secret.mp4');
    c.check('普通 filename 回退',
        context.parseContentDisposition(`attachment; filename="my-video.mp4"`) == 'my-video.mp4');

    c.check('查询参数名称恢复',
        context.getReadableQueryName('https://cdn.example/random.m3u8?title=%E6%97%85%E8%A1%8C%E8%AE%B0%E5%BD%95') == '旅行记录' &&
        !context.getReadableQueryName('https://cdn.example/random.m3u8?title=index') &&
        !context.getReadableQueryName('https://cdn.example/random.m3u8?token=abc'));

    const opaqueNames = [
        'P0cSflF3ZwkdLpi.m3u8',
        'V6KIATQD1bhcKEkG.m3u8',
        '2FHbd_nwoSLYJ-B5.m3u8',
        'tQYvogFDJaJRyAgC.m3u8',
        'LLScl8bVlopXrkwp.m3u8',
        'GKFGzSspx-lmQ1Es.mp4',
        'index.m3u8',
        '550e8400-e29b-41d4-a716-446655440000.mp4',
    ];
    const readableNames = [
        'stream.mp4', 'video.mp4', 'extra.mp4', 'MyCoolVideo2024.mp4',
        'TestLongFilename123.mp4', 'MyInterestingVideo2024.mp4',
        'SomeInterestingVideo.mp4', 'IMG_20241221_123456.mp4', 'movie-trailer.mp4',
    ];
    c.check('随机串、哈希和通用分片名识别为不透明',
        opaqueNames.every(name => context.isOpaqueMediaName(name, name.split('.').pop())),
        opaqueNames.filter(name => !context.isOpaqueMediaName(name, name.split('.').pop())));
    c.check('正常英文与编号文件名保留',
        readableNames.every(name => !context.isOpaqueMediaName(name, name.split('.').pop())),
        readableNames.filter(name => context.isOpaqueMediaName(name, name.split('.').pop())));

    const fallback = context.getMediaDisplayName({
        name: 'P0cSflF3ZwkdLpi.m3u8', ext: 'm3u8', type: 'application/vnd.apple.mpegurl',
        _title: 'X 页面标题',
    }, 8);
    c.check('随机名生成页面标题 + 类型 + 序号',
        fallback.opaque && fallback.text == 'X 页面标题 · M3U8 #8', fallback);
    const readable = context.getMediaDisplayName({ name: '旅行记录.mp4', ext: 'mp4', _title: '页面' }, 1);
    c.check('可读名称原样保留', !readable.opaque && readable.text == '旅行记录.mp4', readable);
    c.check('搜索文本包含可读名、原 URL 和页面标题',
        ['旅行记录', 'https://cdn.example/a.mp4', '页面'].every(text => context.getMediaSearchText({
            displayName: '旅行记录.mp4', rawName: '旅行记录.mp4', url: 'https://cdn.example/a.mp4', title: '页面',
        }).includes(text)));
    c.check('分片识别只覆盖 ts/m4s/m4f',
        ['ts', 'm4s', 'm4f'].every(ext => context.isMediaFragment({ ext })) &&
        !context.isMediaFragment({ ext: 'mp4' }));
    c.check('定位入口只面向媒体资源',
        context.isLocatorMediaData({ ext: 'm3u8', type: 'application/vnd.apple.mpegurl' }) &&
        context.isLocatorMediaData({ ext: 'ts', type: 'video/mp2t' }) &&
        context.isLocatorMediaData({ ext: 'unknown', type: 'audio/mpeg' }) &&
        !context.isLocatorMediaData({ ext: 'png', type: 'image/png' }) &&
        !context.isLocatorMediaData({ ext: 'json', type: 'application/json' }));
});
