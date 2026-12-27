/**
 * 中国移动 App (12.x) 广告与弹窗净化脚本（Loon 专用）
 * - 支持 x-pen: 14 的 AES-128-CBC / PKCS#7 加解密响应及明文 JSON 响应
 * - 精准清理开屏广告素材、SDK 开屏等待时间、首页弹窗/悬浮球、水滴浮层、我的页营销卡片与底部瀑布流
 * - 保留登录、话费/流量查询、账单、欠费/割接提醒及全部基础功能
 */
(function () {
  'use strict';

  const KEY_BYTES = [82, 89, 86, 48, 104, 67, 86, 49, 108, 86, 50, 53, 75, 89, 86, 74];
  const IV_BYTES = [86, 106, 70, 83, 81, 49, 90, 116, 86, 107, 81, 120, 82, 84, 108, 81];

  const ALLOWED_HOSTS = new Set([
    'client.app.coc.10086.cn',
    'clientaccess.10086.cn',
    'apm.app.coc.10086.cn',
  ]);

  const ROUTES = {
    'DN/init/startInit': 'launch',
    'DN/multipleInterfaces/aggregationData': 'aggregate',
    'DN/homepagePopup/getSortInfo': 'popupOrder',
    'DN/dropsAdverService/getDropsAdverNew': 'drops',
    'DN/mypage/getMyPageWaterFall': 'myWaterfall',
    'DN/myPageNew/getMyPageNew': 'my',
    'DN/titleBar/getMetaverse': 'titleBar',
  };

  const POPUP_REMOVE_TYPES = new Set(['1', '3', '4', '5', '6', '7', '10', '16', '17', '18']);
  const MY_REMOVE_AREAS = new Set([
    '20230721008', // 签到浮窗
    '20230721012', // 营销区域
    '20230721020', // AI 智能助理/数字人
    '20230721030', // 我的优选推广
    '20260610006', // 卡券弹出提醒
    '20260610004', // 新通话推广卡片
    '20251230002', // 彩铃扩展推广
  ]);
  const MY_REMOVE_CUBES = new Set(['20240528002', '20260610008', '20260910004']);
  const TITLEBAR_REMOVE_AREAS = new Set(['20230906002', '20250327002']);

  function isObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function hasKey(o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
  }

  function emptyExisting(o, k) {
    if (!isObj(o) || !hasKey(o, k)) return;
    if (Array.isArray(o[k])) o[k] = [];
    else if (isObj(o[k])) o[k] = {};
    else if (typeof o[k] === 'string') o[k] = '';
    else if (o[k] !== null) o[k] = null;
  }

  function emptyString(o, k) {
    if (isObj(o) && typeof o[k] === 'string') o[k] = '';
  }

  function filterArray(o, k, pred) {
    if (isObj(o) && Array.isArray(o[k])) o[k] = o[k].filter(pred);
  }

  function transform(data, route) {
    if (!isObj(data) || data.retCode !== '000000') return false;
    const r = data.rspBody;

    if (route === 'drops') {
      if (isObj(r) && hasKey(r, 'iconUrl') && hasKey(r, 'showNum')) {
        delete data.rspBody;
        return true;
      }
      return false;
    }

    if (route === 'myWaterfall') {
      if (Array.isArray(r) && r.length > 0) {
        data.rspBody = [];
        return true;
      }
      return false;
    }

    if (!isObj(r)) return false;

    if (route === 'launch') {
      // 仅清空开屏广告图/视频/跳转与 SDK 开屏等待时间，完整保留版本、隐私、登录与业务开关
      for (const k of ['startImgurl', 'videoUrl', 'actionUrl', 'marketId', 'videoMarketId']) {
        emptyString(r, k);
      }
      if (hasKey(r, 'startImgInfo')) delete r.startImgInfo;
      if (typeof r.sdkAdWaitTime === 'number') r.sdkAdWaitTime = 0;
      else if (typeof r.sdkAdWaitTime === 'string') r.sdkAdWaitTime = '0';
      if (typeof r.preloadSwitch === 'string') r.preloadSwitch = '0';
      return true;
    }

    if (route === 'aggregate') {
      // 仅清理弹窗与悬浮球推广，保留割接/欠费/省码切换/eSIM等业务提醒
      const popupKeys = [
        'iopBirthdayPopup',
        'iopBridalGiftPopup',
        'popUpList',
        'drawerOpens',
        'englishPop',
        'topPullSecond',
        'systematicNotification',
        'lingxiEpiphany',
        'cardPopup',
        'clipboardPop',
        'cardReminderPopup',
      ];
      for (const k of popupKeys) emptyExisting(r, k);
      emptyExisting(r.maskedInfoDbList, 'maskedInfoDb');
      if (isObj(r.suspensionAdver)) {
        for (const k of ['pageList', 'suspensionList', 'liveSuspensionList', 'lingXiPageList', 'floatingWindow']) {
          if (Array.isArray(r.suspensionAdver[k])) r.suspensionAdver[k] = [];
        }
      }
      return true;
    }

    if (route === 'popupOrder') {
      filterArray(r, 'popupSort', (x) => !isObj(x) || !POPUP_REMOVE_TYPES.has(String(x.popupType)));
      return true;
    }

    if (route === 'my') {
      filterArray(r, 'areaList', (a) => !isObj(a) || !MY_REMOVE_AREAS.has(String(a.areaId)));
      filterArray(r, 'cubeList', (a) => !isObj(a) || !MY_REMOVE_CUBES.has(String(a.areaId)));
      return true;
    }

    if (route === 'titleBar') {
      filterArray(r, 'areaList', (a) => !isObj(a) || !TITLEBAR_REMOVE_AREAS.has(String(a.areaId)));
      return true;
    }

    return false;
  }

  // ===== 纯 JS AES-128-CBC / PKCS#7 实现（零外部依赖） =====
  function gfMul(a, b) {
    let res = 0;
    for (let i = 0; i < 8; i++) {
      if (b & 1) res ^= a;
      const hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1b;
      b >>>= 1;
    }
    return res;
  }

  function gfPow(a, e) {
    let res = 1;
    while (e > 0) {
      if (e & 1) res = gfMul(res, a);
      a = gfMul(a, a);
      e >>>= 1;
    }
    return res;
  }

  const SBOX = new Uint8Array(256);
  const INV_SBOX = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const inv = i === 0 ? 0 : gfPow(i, 254);
    const s = inv ^ ((inv << 1) | (inv >>> 7)) ^ ((inv << 2) | (inv >>> 6)) ^ ((inv << 3) | (inv >>> 5)) ^ ((inv << 4) | (inv >>> 4)) ^ 0x63;
    SBOX[i] = s & 0xff;
    INV_SBOX[s & 0xff] = i;
  }

  const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36];

  function expandKey128(key) {
    const w = new Uint8Array(176);
    for (let i = 0; i < 16; i++) w[i] = key[i];
    for (let i = 16, r = 0; i < 176; i += 4) {
      let t0 = w[i - 4], t1 = w[i - 3], t2 = w[i - 2], t3 = w[i - 1];
      if (i % 16 === 0) {
        const tmp = t0;
        t0 = SBOX[t1] ^ RCON[r++];
        t1 = SBOX[t2];
        t2 = SBOX[t3];
        t3 = SBOX[tmp];
      }
      w[i] = w[i - 16] ^ t0;
      w[i + 1] = w[i - 15] ^ t1;
      w[i + 2] = w[i - 14] ^ t2;
      w[i + 3] = w[i - 13] ^ t3;
    }
    return w;
  }

  const ROUND_KEYS = expandKey128(KEY_BYTES);

  function addRoundKey(s, rk, off) {
    for (let i = 0; i < 16; i++) s[i] ^= rk[off + i];
  }

  function encryptBlock(inp) {
    const s = Uint8Array.from(inp);
    addRoundKey(s, ROUND_KEYS, 0);
    for (let round = 1; round <= 10; round++) {
      for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];
      let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
      t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
      t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
      if (round < 10) {
        for (let c = 0; c < 16; c += 4) {
          const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
          s[c] = gfMul(2, a0) ^ gfMul(3, a1) ^ a2 ^ a3;
          s[c + 1] = a0 ^ gfMul(2, a1) ^ gfMul(3, a2) ^ a3;
          s[c + 2] = a0 ^ a1 ^ gfMul(2, a2) ^ gfMul(3, a3);
          s[c + 3] = gfMul(3, a0) ^ a1 ^ a2 ^ gfMul(2, a3);
        }
      }
      addRoundKey(s, ROUND_KEYS, round * 16);
    }
    return s;
  }

  function decryptBlock(inp) {
    const s = Uint8Array.from(inp);
    addRoundKey(s, ROUND_KEYS, 160);
    for (let round = 9; round >= 0; round--) {
      let t = s[13]; s[13] = s[9]; s[9] = s[5]; s[5] = s[1]; s[1] = t;
      t = s[2]; s[2] = s[10]; s[10] = t; t = s[6]; s[6] = s[14]; s[14] = t;
      t = s[3]; s[3] = s[7]; s[7] = s[11]; s[11] = s[15]; s[15] = t;
      for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]];
      addRoundKey(s, ROUND_KEYS, round * 16);
      if (round > 0) {
        for (let c = 0; c < 16; c += 4) {
          const a0 = s[c], a1 = s[c + 1], a2 = s[c + 2], a3 = s[c + 3];
          s[c] = gfMul(14, a0) ^ gfMul(11, a1) ^ gfMul(13, a2) ^ gfMul(9, a3);
          s[c + 1] = gfMul(9, a0) ^ gfMul(14, a1) ^ gfMul(11, a2) ^ gfMul(13, a3);
          s[c + 2] = gfMul(13, a0) ^ gfMul(9, a1) ^ gfMul(14, a2) ^ gfMul(11, a3);
          s[c + 3] = gfMul(11, a0) ^ gfMul(13, a1) ^ gfMul(9, a2) ^ gfMul(14, a3);
        }
      }
    }
    return s;
  }

  function aesCbcEncrypt(plainBytes) {
    const pad = 16 - (plainBytes.length % 16);
    const padded = new Uint8Array(plainBytes.length + pad);
    padded.set(plainBytes);
    padded.fill(pad, plainBytes.length);
    const out = new Uint8Array(padded.length);
    let prev = Uint8Array.from(IV_BYTES);
    const block = new Uint8Array(16);
    for (let i = 0; i < padded.length; i += 16) {
      for (let j = 0; j < 16; j++) block[j] = padded[i + j] ^ prev[j];
      const enc = encryptBlock(block);
      out.set(enc, i);
      prev = enc;
    }
    return out;
  }

  function aesCbcDecrypt(cipherBytes) {
    if (!cipherBytes.length || cipherBytes.length % 16 !== 0) {
      throw new Error('invalid_cipher_length');
    }
    const out = new Uint8Array(cipherBytes.length);
    let prev = Uint8Array.from(IV_BYTES);
    for (let i = 0; i < cipherBytes.length; i += 16) {
      const slice = cipherBytes.subarray(i, i + 16);
      const dec = decryptBlock(slice);
      for (let j = 0; j < 16; j++) out[i + j] = dec[j] ^ prev[j];
      prev = slice;
    }
    const pad = out[out.length - 1];
    if (pad < 1 || pad > 16) throw new Error('invalid_padding');
    for (let i = out.length - pad; i < out.length; i++) {
      if (out[i] !== pad) throw new Error('invalid_padding');
    }
    return out.subarray(0, out.length - pad);
  }

  const B64_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const B64_REV = new Int16Array(128).fill(-1);
  for (let i = 0; i < 64; i++) B64_REV[B64_ALPHA.charCodeAt(i)] = i;

  function b64Decode(str) {
    const clean = str.replace(/\s+/g, '');
    const out = [];
    for (let i = 0; i < clean.length; i += 4) {
      const c0 = B64_REV[clean.charCodeAt(i)];
      const c1 = B64_REV[clean.charCodeAt(i + 1)];
      const c2 = clean[i + 2] === '=' ? -2 : B64_REV[clean.charCodeAt(i + 2)];
      const c3 = clean[i + 3] === '=' ? -2 : B64_REV[clean.charCodeAt(i + 3)];
      if (c0 < 0 || c1 < 0 || c2 === -1 || c3 === -1) throw new Error('invalid_base64');
      out.push((c0 << 2) | (c1 >>> 4));
      if (c2 >= 0) out.push(((c1 & 15) << 4) | (c2 >>> 2));
      if (c3 >= 0) out.push(((c2 & 3) << 6) | c3);
    }
    return new Uint8Array(out);
  }

  function b64Encode(bytes) {
    const parts = [];
    for (let i = 0; i < bytes.length; i += 3) {
      const b0 = bytes[i];
      const has1 = i + 1 < bytes.length;
      const has2 = i + 2 < bytes.length;
      const b1 = has1 ? bytes[i + 1] : 0;
      const b2 = has2 ? bytes[i + 2] : 0;
      parts.push(
        B64_ALPHA[b0 >>> 2],
        B64_ALPHA[((b0 & 3) << 4) | (b1 >>> 4)],
        has1 ? B64_ALPHA[((b1 & 15) << 2) | (b2 >>> 6)] : '=',
        has2 ? B64_ALPHA[b2 & 63] : '='
      );
    }
    return parts.join('');
  }

  function utf8Encode(str) {
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let cp = str.charCodeAt(i);
      if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
        const lo = str.charCodeAt(++i);
        cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
      }
      if (cp < 0x80) out.push(cp);
      else if (cp < 0x800) out.push(0xc0 | (cp >>> 6), 0x80 | (cp & 0x3f));
      else if (cp < 0x10000) out.push(0xe0 | (cp >>> 12), 0x80 | ((cp >>> 6) & 0x3f), 0x80 | (cp & 0x3f));
      else out.push(0xf0 | (cp >>> 18), 0x80 | ((cp >>> 12) & 0x3f), 0x80 | ((cp >>> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
    return new Uint8Array(out);
  }

  function utf8Decode(bytes) {
    const chunks = [];
    let units = [];
    for (let i = 0; i < bytes.length; ) {
      const b0 = bytes[i++];
      if (b0 < 0x80) {
        units.push(b0);
      } else if ((b0 & 0xe0) === 0xc0) {
        units.push(((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f));
      } else if ((b0 & 0xf0) === 0xe0) {
        units.push(((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
      } else {
        const cp = (((b0 & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)) - 0x10000;
        units.push(0xd800 + (cp >>> 10), 0xdc00 + (cp & 0x3ff));
      }
      if (units.length >= 4096) {
        chunks.push(String.fromCharCode.apply(null, units));
        units = [];
      }
    }
    if (units.length) chunks.push(String.fromCharCode.apply(null, units));
    return chunks.join('');
  }

  function getHeader(headers, name) {
    if (!headers) return '';
    const target = name.toLowerCase();
    for (const k of Object.keys(headers)) {
      if (k.toLowerCase() === target) return String(headers[k]);
    }
    return '';
  }

  function rewrite(request, response) {
    const m = /^https:\/\/([^/:?#]+)(?::\d+)?([^?#]*)/.exec(request.url || '');
    if (!m || !ALLOWED_HOSTS.has(m[1]) || request.method !== 'POST') return null;
    if (!m[2].startsWith('/biz-orange/')) return null;
    const route = ROUTES[m[2].slice('/biz-orange/'.length)];
    if (!route || typeof response.body !== 'string' || !response.body) return null;

    const status = response.status != null ? response.status : response.statusCode;
    if (status && status !== 200) return null;

    const xPen = getHeader(response.headers, 'x-pen').trim();
    let plain;
    if (xPen === '14') {
      plain = utf8Decode(aesCbcDecrypt(b64Decode(response.body)));
    } else if (!xPen && /^\s*\{/.test(response.body)) {
      plain = response.body;
    } else {
      return null;
    }

    const obj = JSON.parse(plain);
    const before = JSON.stringify(obj);
    if (!transform(obj, route)) return null;
    const after = JSON.stringify(obj);
    if (before === after) return null;

    return xPen === '14' ? b64Encode(aesCbcEncrypt(utf8Encode(after))) : after;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { rewrite, transform, aesCbcEncrypt, aesCbcDecrypt, b64Encode, b64Decode, utf8Encode, utf8Decode };
  } else {
    try {
      const body = rewrite($request, $response);
      $done(body !== null ? { body } : {});
    } catch (err) {
      if (typeof console !== 'undefined') {
        console.log('[ChinaMobile AdBlock] skip due to error: ' + err);
      }
      $done({});
    }
  }
})();
