/**
 * 封面高清 URL 升级：很多源给的是带缩略图参数的小图，
 * 拉到轮播大图/高 DPR 网格就糊。这里只改写有公开文档依据的
 * 通用 CDN 缩略参数（七牛 imageView2、阿里云 OSS x-oss-process、
 * 腾讯云 imageMogr2、imgix 式 w/h、WordPress 尺寸后缀、MangaDex
 * .256/.512 档位），不猜站点私有规则。改写后加载失败时调用方
 * 用原 URL 回退（CachedImage fallbackSrc），不会把封面改没。
 *
 * 关键：w 和 h 必须同比例缩放。只抬 w 不抬 h（如包子封面
 * ?w=285&h=375 改成 ?w=1080&h=375）服务端会按新宽高强制
 * 拉伸，封面直接扭曲——轮播和网格都中招过。
 */
export function hiResCover(url: string | undefined, targetWidth: number): string | undefined {
  if (!url || !/^https?:\/\//i.test(url)) return url;
  let out = url;
  // MangaDex：.256/.512 两档缩略图，源常给 .256
  if (targetWidth > 256) {
    out = out.replace(/(\.256)(\.(?:jpg|jpeg|png|webp))(?=$|\?)/i, ".512$2");
  }
  // 七牛 imageView2/2/w/200/h/280、imageView2/1/w/200
  out = scalePair(out, /(imageView2\/\d+\/w\/)(\d+)/i, /(imageView2\/[^?]*?\/h\/)(\d+)/i, targetWidth);
  // 阿里云 OSS：x-oss-process=image/resize,w_200,h_280
  out = scalePair(out, /(resize,w_)(\d+)/i, /(resize,[^&]*?h_)(\d+)/i, targetWidth);
  // 腾讯云：imageMogr2/thumbnail/200x280 或 thumbnail/200x（去掉 h 只定宽，比例自适应）
  out = out.replace(/(imageMogr2\/thumbnail\/)(\d+)(x\d*)?/i, (_m, p, w) =>
    Number(w) < targetWidth ? `${p}${targetWidth}x` : _m);
  // WordPress 等尺寸后缀：cover-150x200.jpg -> cover.jpg（原图）
  out = out.replace(/-(\d{2,4})x(\d{2,4})(\.(?:jpg|jpeg|png|webp))(?=$|\?)/i,
    (m, w, _h, ext) => (Number(w) < targetWidth ? ext : m));
  // imgix/通用查询参数：?w=200&h=280（仅当值明显小于目标时抬高，
  // 带签名参数的 URL 不动，避免签名失效）
  if (!/[?&](sign|signature|token|expires|auth_key)=/i.test(out)) {
    out = scalePair(out, /([?&]w=)(\d+)/i, /([?&]h=)(\d+)/i, targetWidth);
    out = scalePair(out, /([?&]width=)(\d+)/i, /([?&]height=)(\d+)/i, targetWidth);
  }
  return out;
}

/** w 抬到 targetWidth 时 h 按同一倍率缩放；只有 h 时按 h 的 1.4 倍宽估算同理 */
function scalePair(
  url: string,
  wRe: RegExp,
  hRe: RegExp,
  targetWidth: number,
): string {
  const wm = url.match(wRe);
  const hm = url.match(hRe);
  if (wm && Number(wm[2]) > 0 && Number(wm[2]) < targetWidth) {
    const factor = targetWidth / Number(wm[2]);
    let out = url.replace(wRe, (_m, p) => `${p}${targetWidth}`);
    if (hm && Number(hm[2]) > 0) {
      out = out.replace(hRe, (_m, p) => `${p}${Math.round(Number(hm[2]) * factor)}`);
    }
    return out;
  }
  if (!wm && hm && Number(hm[2]) > 0 && Number(hm[2]) < targetWidth * 1.4) {
    // 只有 h：抬到与目标宽相称的高度（封面约 1.4 高宽比）
    return url.replace(hRe, (_m, p) => `${p}${Math.round(targetWidth * 1.4)}`);
  }
  return url;
}
