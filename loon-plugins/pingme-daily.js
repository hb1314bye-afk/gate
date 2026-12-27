/**
 * PingMe 每日自动签到 + 视频奖励（Loon / Surge 通用优化版）
 * - 自动按 callpin（回退 email/phone）对账号去重合并，App 升级或定位变化不再产生重复账号
 * - 修复参数双重 URL 编码问题，请求参数与 MD5 签名与官方 PingMe iOS 客户端完全一致
 * - 保留真实抓包 User-Agent，消除 query 与 UA 系统版本不一致的风控特征
 * - 支持视频期间越过 24h 冷却边界自动补签，避免临界时间漏签
 * - 通知推送后延迟 400ms 再执行 $done()，避免 Loon WKWebView 抢先销毁上下文导致丢通知
 */

const scriptName = 'PingMe';
const storeKey = 'pingme_accounts_v1';
const SECRET = '0fOiukQq7jXZV2GRi9LGlO';
const MAX_VIDEO = 5;
const VIDEO_DELAY = 8000;
const ACCOUNT_GAP = 3500;
const NOTIFY_FLUSH_MS = 400;

let hasPostedNotification = false;

function readStore(key) {
  if (typeof $persistentStore !== 'undefined' && $persistentStore.read) {
    return $persistentStore.read(key);
  }
  if (typeof $prefs !== 'undefined' && $prefs.valueForKey) {
    return $prefs.valueForKey(key);
  }
  return null;
}

function writeStore(value, key) {
  const str = String(value);
  if (typeof $persistentStore !== 'undefined' && $persistentStore.write) {
    return $persistentStore.write(str, key);
  }
  if (typeof $prefs !== 'undefined' && $prefs.setValueForKey) {
    return $prefs.setValueForKey(str, key);
  }
  return false;
}

function httpGet(url, headers) {
  return new Promise((resolve, reject) => {
    if (!url) {
      reject({ error: 'Missing HTTP request URL' });
      return;
    }
    if (typeof $httpClient !== 'undefined' && $httpClient.get) {
      try {
        $httpClient.get({ url, headers: headers || {} }, (error, response, data) => {
          if (error) {
            reject({ error: String(error) });
            return;
          }
          resolve({
            body: typeof data === 'string' ? data : '',
            statusCode: response ? (response.status || response.statusCode || 0) : 0,
            headers: response ? (response.headers || {}) : {}
          });
        });
      } catch (e) {
        reject({ error: String(e) });
      }
      return;
    }
    if (typeof $task !== 'undefined' && $task.fetch) {
      $task.fetch({ url, method: 'GET', headers: headers || {} }).then(resolve, reject);
      return;
    }
    reject({ error: 'No supported HTTP client' });
  });
}

function postNotification(title, subtitle, body) {
  hasPostedNotification = true;
  const t = String(title || '');
  const s = String(subtitle || '');
  const b = String(body || '');
  console.log(`【${t} 通知】${s}\n${b}`);
  if (typeof $notification !== 'undefined' && $notification.post) {
    $notification.post(t, s, b);
  } else if (typeof $notify === 'function') {
    $notify(t, s, b);
  }
}

function finish(result) {
  const doneFn = () => {
    if (typeof result !== 'undefined') $done(result);
    else $done();
  };
  if (hasPostedNotification) {
    setTimeout(doneFn, NOTIFY_FLUSH_MS);
  } else {
    doneFn();
  }
}

function MD5(string) {
  function RotateLeft(lValue, iShiftBits) { return (lValue << iShiftBits) | (lValue >>> (32 - iShiftBits)); }
  function AddUnsigned(lX, lY) {
    const lX4 = lX & 0x40000000, lY4 = lY & 0x40000000, lX8 = lX & 0x80000000, lY8 = lY & 0x80000000;
    const lResult = (lX & 0x3FFFFFFF) + (lY & 0x3FFFFFFF);
    if (lX4 & lY4) return lResult ^ 0x80000000 ^ lX8 ^ lY8;
    if (lX4 | lY4) return (lResult & 0x40000000) ? (lResult ^ 0xC0000000 ^ lX8 ^ lY8) : (lResult ^ 0x40000000 ^ lX8 ^ lY8);
    return lResult ^ lX8 ^ lY8;
  }
  function F(x, y, z) { return (x & y) | ((~x) & z); }
  function G(x, y, z) { return (x & z) | (y & (~z)); }
  function H(x, y, z) { return x ^ y ^ z; }
  function I(x, y, z) { return y ^ (x | (~z)); }
  function FF(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(F(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }
  function GG(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(G(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }
  function HH(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(H(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }
  function II(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(I(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }
  function ConvertToWordArray(str) {
    const lMessageLength = str.length;
    const lNumberOfWords_temp1 = lMessageLength + 8;
    const lNumberOfWords_temp2 = (lNumberOfWords_temp1 - (lNumberOfWords_temp1 % 64)) / 64;
    const lNumberOfWords = (lNumberOfWords_temp2 + 1) * 16;
    const lWordArray = Array(lNumberOfWords - 1).fill(0);
    let lBytePosition = 0, lByteCount = 0;
    while (lByteCount < lMessageLength) {
      const lWordCount = (lByteCount - (lByteCount % 4)) / 4;
      lBytePosition = (lByteCount % 4) * 8;
      lWordArray[lWordCount] |= str.charCodeAt(lByteCount) << lBytePosition;
      lByteCount++;
    }
    const lWordCount = (lByteCount - (lByteCount % 4)) / 4;
    lBytePosition = (lByteCount % 4) * 8;
    lWordArray[lWordCount] |= 0x80 << lBytePosition;
    lWordArray[lNumberOfWords - 2] = lMessageLength << 3;
    lWordArray[lNumberOfWords - 1] = lMessageLength >>> 29;
    return lWordArray;
  }
  function WordToHex(lValue) {
    let WordToHexValue = '';
    for (let lCount = 0; lCount <= 3; lCount++) {
      const lByte = (lValue >>> (lCount * 8)) & 255;
      const WordToHexValue_temp = '0' + lByte.toString(16);
      WordToHexValue += WordToHexValue_temp.substr(WordToHexValue_temp.length - 2, 2);
    }
    return WordToHexValue;
  }
  const x = ConvertToWordArray(string);
  let a = 0x67452301, b = 0xEFCDAB89, c = 0x98BADCFE, d = 0x10325476;
  const S11 = 7, S12 = 12, S13 = 17, S14 = 22, S21 = 5, S22 = 9, S23 = 14, S24 = 20;
  const S31 = 4, S32 = 11, S33 = 16, S34 = 23, S41 = 6, S42 = 10, S43 = 15, S44 = 21;
  for (let k = 0; k < x.length; k += 16) {
    const AA = a, BB = b, CC = c, DD = d;
    a = FF(a,b,c,d,x[k+0],S11,0xD76AA478); d = FF(d,a,b,c,x[k+1],S12,0xE8C7B756); c = FF(c,d,a,b,x[k+2],S13,0x242070DB); b = FF(b,c,d,a,x[k+3],S14,0xC1BDCEEE);
    a = FF(a,b,c,d,x[k+4],S11,0xF57C0FAF); d = FF(d,a,b,c,x[k+5],S12,0x4787C62A); c = FF(c,d,a,b,x[k+6],S13,0xA8304613); b = FF(b,c,d,a,x[k+7],S14,0xFD469501);
    a = FF(a,b,c,d,x[k+8],S11,0x698098D8); d = FF(d,a,b,c,x[k+9],S12,0x8B44F7AF); c = FF(c,d,a,b,x[k+10],S13,0xFFFF5BB1); b = FF(b,c,d,a,x[k+11],S14,0x895CD7BE);
    a = FF(a,b,c,d,x[k+12],S11,0x6B901122); d = FF(d,a,b,c,x[k+13],S12,0xFD987193); c = FF(c,d,a,b,x[k+14],S13,0xA679438E); b = FF(b,c,d,a,x[k+15],S14,0x49B40821);
    a = GG(a,b,c,d,x[k+1],S21,0xF61E2562); d = GG(d,a,b,c,x[k+6],S22,0xC040B340); c = GG(c,d,a,b,x[k+11],S23,0x265E5A51); b = GG(b,c,d,a,x[k+0],S24,0xE9B6C7AA);
    a = GG(a,b,c,d,x[k+5],S21,0xD62F105D); d = GG(d,a,b,c,x[k+10],S22,0x02441453); c = GG(c,d,a,b,x[k+15],S23,0xD8A1E681); b = GG(b,c,d,a,x[k+4],S24,0xE7D3FBC8);
    a = GG(a,b,c,d,x[k+9],S21,0x21E1CDE6); d = GG(d,a,b,c,x[k+14],S22,0xC33707D6); c = GG(c,d,a,b,x[k+3],S23,0xF4D50D87); b = GG(b,c,d,a,x[k+8],S24,0x455A14ED);
    a = GG(a,b,c,d,x[k+13],S21,0xA9E3E905); d = GG(d,a,b,c,x[k+2],S22,0xFCEFA3F8); c = GG(c,d,a,b,x[k+7],S23,0x676F02D9); b = GG(b,c,d,a,x[k+12],S24,0x8D2A4C8A);
    a = HH(a,b,c,d,x[k+5],S31,0xFFFA3942); d = HH(d,a,b,c,x[k+8],S32,0x8771F681); c = HH(c,d,a,b,x[k+11],S33,0x6D9D6122); b = HH(b,c,d,a,x[k+14],S34,0xFDE5380C);
    a = HH(a,b,c,d,x[k+1],S31,0xA4BEEA44); d = HH(d,a,b,c,x[k+4],S32,0x4BDECFA9); c = HH(c,d,a,b,x[k+7],S33,0xF6BB4B60); b = HH(b,c,d,a,x[k+10],S34,0xBEBFBC70);
    a = HH(a,b,c,d,x[k+13],S31,0x289B7EC6); d = HH(d,a,b,c,x[k+0],S32,0xEAA127FA); c = HH(c,d,a,b,x[k+3],S33,0xD4EF3085); b = HH(b,c,d,a,x[k+6],S34,0x04881D05);
    a = HH(a,b,c,d,x[k+9],S31,0xD9D4D039); d = HH(d,a,b,c,x[k+12],S32,0xE6DB99E5); c = HH(c,d,a,b,x[k+15],S33,0x1FA27CF8); b = HH(b,c,d,a,x[k+2],S34,0xC4AC5665);
    a = II(a,b,c,d,x[k+0],S41,0xF4292244); d = II(d,a,b,c,x[k+7],S42,0x432AFF97); c = II(c,d,a,b,x[k+14],S43,0xAB9423A7); b = II(b,c,d,a,x[k+5],S44,0xFC93A039);
    a = II(a,b,c,d,x[k+12],S41,0x655B59C3); d = II(d,a,b,c,x[k+3],S42,0x8F0CCC92); c = II(c,d,a,b,x[k+10],S43,0xFFEFF47D); b = II(b,c,d,a,x[k+1],S44,0x85845DD1);
    a = II(a,b,c,d,x[k+8],S41,0x6FA87E4F); d = II(d,a,b,c,x[k+15],S42,0xFE2CE6E0); c = II(c,d,a,b,x[k+6],S43,0xA3014314); b = II(b,c,d,a,x[k+13],S44,0x4E0811A1);
    a = II(a,b,c,d,x[k+4],S41,0xF7537E82); d = II(d,a,b,c,x[k+11],S42,0xBD3AF235); c = II(c,d,a,b,x[k+2],S43,0x2AD7D2BB); b = II(b,c,d,a,x[k+9],S44,0xEB86D391);
    a = AddUnsigned(a,AA); b = AddUnsigned(b,BB); c = AddUnsigned(c,CC); d = AddUnsigned(d,DD);
  }
  return (WordToHex(a) + WordToHex(b) + WordToHex(c) + WordToHex(d)).toLowerCase();
}

function safeDecodeOnce(v) {
  if (typeof v !== 'string') return String(v == null ? '' : v);
  try {
    return decodeURIComponent(v);
  } catch (e) {
    return v;
  }
}

function getUTCSignDate() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${now.getUTCFullYear()}-${pad(now.getUTCMonth() + 1)}-${pad(now.getUTCDate())} ${pad(now.getUTCHours())}:${pad(now.getUTCMinutes())}:${pad(now.getUTCSeconds())}`;
}

function normalizeHeaderNameMap(headers) {
  const out = {};
  Object.keys(headers || {}).forEach(k => { out[k] = headers[k]; });
  return out;
}

function parseRawQuery(url) {
  const query = (String(url || '').split('?')[1] || '').split('#')[0];
  const rawMap = {};
  query.split('&').forEach(pair => {
    if (!pair) return;
    const idx = pair.indexOf('=');
    if (idx < 0) return;
    const k = pair.slice(0, idx);
    const v = pair.slice(idx + 1);
    rawMap[k] = v;
  });
  return rawMap;
}

// 稳定账号身份标识：优先 callpin，其次 email/phone，避免 App 升级/定位变化产生重复账号
function accountIdentityOf(paramsRaw) {
  const p = paramsRaw || {};
  const callpin = safeDecodeOnce(p.callpin || '').trim();
  if (callpin) return `callpin:${callpin}`;
  const email = safeDecodeOnce(p.email || '').trim().toLowerCase();
  if (email) return `email:${email}`;
  const phone = safeDecodeOnce(p.phone || '').trim();
  if (phone) return `phone:${phone}`;
  const drop = { sign: 1, signDate: 1, timestamp: 1, ts: 1, nonce: 1, random: 1, reqTime: 1, reqId: 1, requestId: 1, appversion: 1, gps: 1, systemversion: 1 };
  const base = Object.keys(p).filter(k => !drop[k]).sort().map(k => `${k}=${safeDecodeOnce(p[k])}`).join('&');
  return `fp:${MD5(base).slice(0, 12)}`;
}

function accountIdFromIdentity(identity) {
  return MD5(identity).slice(0, 12);
}

function getEmail(acc) {
  if (acc && acc.email) return acc.email;
  const raw = acc && acc.capture && acc.capture.paramsRaw ? (acc.capture.paramsRaw.email || '') : '';
  return safeDecodeOnce(raw);
}

function dedupeStore(store) {
  const byIdentity = {};
  const identityOrder = [];
  let changed = false;

  const existingIds = (store.order || []).filter(id => store.accounts[id]);
  Object.keys(store.accounts || {}).forEach(id => {
    if (existingIds.indexOf(id) === -1) existingIds.push(id);
  });

  existingIds.forEach(id => {
    const acc = store.accounts[id];
    if (!acc || !acc.capture || !acc.capture.paramsRaw) {
      changed = true;
      return;
    }
    const ident = accountIdentityOf(acc.capture.paramsRaw);
    if (!byIdentity[ident]) {
      byIdentity[ident] = { id, acc };
      identityOrder.push(ident);
    } else {
      changed = true;
      const cur = byIdentity[ident];
      const curTs = cur.acc.updatedAt || cur.acc.createdAt || 0;
      const newTs = acc.updatedAt || acc.createdAt || 0;
      if (newTs >= curTs) {
        const merged = Object.assign({}, acc, {
          createdAt: Math.min(cur.acc.createdAt || newTs, acc.createdAt || newTs)
        });
        byIdentity[ident] = { id, acc: merged };
      } else {
        cur.acc.createdAt = Math.min(cur.acc.createdAt || curTs, acc.createdAt || curTs);
      }
    }
  });

  if (changed) {
    const nextAccounts = {};
    const nextOrder = [];
    identityOrder.forEach((ident, idx) => {
      const item = byIdentity[ident];
      const acc = item.acc;
      acc.id = item.id;
      if (!acc.alias || /^账号\d+$/.test(acc.alias)) {
        acc.alias = `账号${idx + 1}`;
      }
      acc.uaSeed = idx;
      nextAccounts[item.id] = acc;
      nextOrder.push(item.id);
    });
    store.accounts = nextAccounts;
    store.order = nextOrder;
  }

  return changed;
}

function loadStore() {
  const raw = readStore(storeKey);
  if (!raw) return { version: 1, accounts: {}, order: [] };
  try {
    const obj = JSON.parse(raw);
    if (!obj.accounts) obj.accounts = {};
    if (!Array.isArray(obj.order)) obj.order = Object.keys(obj.accounts);
    if (dedupeStore(obj)) {
      saveStore(obj);
    }
    return obj;
  } catch (e) {
    return { version: 1, accounts: {}, order: [] };
  }
}

function saveStore(store) {
  writeStore(JSON.stringify(store), storeKey);
}

// 严格复刻官方客户端单次解码后排序签名 + 单次 encodeURIComponent 发送，消除双重编码
function buildSignedParams(capture, overrideDeviceId) {
  const params = {};
  Object.keys(capture.paramsRaw || {}).forEach(k => {
    if (k !== 'sign' && k !== 'signDate') {
      params[k] = safeDecodeOnce(capture.paramsRaw[k]);
    }
  });
  if (overrideDeviceId && params.uniquedeviceid) {
    params.uniquedeviceid = overrideDeviceId;
  }
  params.signDate = getUTCSignDate();
  const signBase = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&');
  params.sign = MD5(signBase + SECRET);
  return params;
}

function buildUrl(path, capture, overrideDeviceId) {
  const params = buildSignedParams(capture, overrideDeviceId);
  const qs = Object.keys(params).map(k => `${k}=${encodeURIComponent(params[k])}`).join('&');
  return `https://api.pingmeapp.net/app/${path}?${qs}`;
}

function randHex(n) {
  let s = '';
  for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 16).toString(16);
  return s.toUpperCase();
}

function genFakeDeviceId() {
  return `${randHex(8)}-${randHex(4)}-${randHex(4)}-${randHex(4)}-${randHex(12)}PingMeIOS`;
}

function buildHeaders(capture, baseUA) {
  const headers = {};
  Object.keys(capture.headers || {}).forEach(k => {
    const lk = k.toLowerCase();
    if (
      lk === 'content-length' ||
      lk === ':authority' || lk === ':method' || lk === ':path' || lk === ':scheme' ||
      lk === 'user-agent' || lk === 'connection' || lk === 'proxy-connection' || lk === 'keep-alive'
    ) {
      return;
    }
    headers[k] = capture.headers[k];
  });
  headers['Host'] = 'api.pingmeapp.net';
  headers['Accept'] = headers['Accept'] || 'application/json';
  headers['User-Agent'] = (baseUA && typeof baseUA === 'string')
    ? baseUA
    : 'PingMe/1.9.5 (tel.pingme; build:56; iOS 16.5.0) Alamofire/5.12.0';
  headers['Connection'] = 'close';
  return headers;
}

function isDeregistered(msg) {
  return typeof msg === 'string' && msg.indexOf('已被注销') !== -1;
}

function removeAccounts(store, ids) {
  const removed = [];
  ids.forEach(id => {
    if (store.accounts[id]) {
      const em = getEmail(store.accounts[id]);
      removed.push((store.accounts[id].alias || id) + (em ? `(${em})` : ''));
      delete store.accounts[id];
    }
    const pos = store.order.indexOf(id);
    if (pos !== -1) store.order.splice(pos, 1);
  });
  return removed;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function formatCoins(val) {
  const n = Number(val);
  if (!isFinite(n)) return String(val);
  return Number(n.toFixed(4)).toString();
}

function runAccount(acc, index, total) {
  const email = getEmail(acc);
  const tag = total > 1 ? `[账号${index + 1}/${total} ${acc.alias || acc.id}]` : `[${acc.alias || '主账号'}]`;
  const headers = buildHeaders(acc.capture, acc.baseUA);
  const fakeDeviceId = genFakeDeviceId();
  const msgs = [`${tag}${email ? ` ${email}` : ''}`];
  const state = {
    deregistered: false,
    startBalance: null,
    endBalance: null,
    checkInOk: false,
    checkInAlready: false,
    videoOk: 0,
    videoBonusSum: 0,
    videoStopMsg: ''
  };

  function fetchApi(path, useFakeId) {
    const overrideId = useFakeId ? fakeDeviceId : null;
    const attempt = (n) => httpGet(buildUrl(path, acc.capture, overrideId), headers)
      .catch(err => {
        const m = err && (err.error || String(err));
        if (n < 3 && /SSL|SSLSessionState|timeout|timed out|reset|connection|network|stream closed|closed|EOF/i.test(m || '')) {
          return sleep(1500).then(() => attempt(n + 1));
        }
        throw err;
      });
    return attempt(1);
  }

  function doVideoLoop(count) {
    let i = 0;
    function next() {
      if (i >= count) return Promise.resolve();
      return new Promise(resolve => {
        setTimeout(() => {
          i++;
          fetchApi('videoBonus', true).then(res => {
            try {
              const d = JSON.parse(res.body);
              if (d.retcode === 0) {
                const b = Number(d.result && d.result.bonus) || 0;
                state.videoOk++;
                state.videoBonusSum += b;
                resolve(next());
              } else {
                state.videoStopMsg = d.retmsg || `retcode=${d.retcode}`;
                resolve();
              }
            } catch (e) {
              state.videoStopMsg = '响应解析失败';
              resolve();
            }
          }).catch(err => {
            state.videoStopMsg = err.error || '请求失败';
            resolve();
          });
        }, i === 0 ? 1500 : VIDEO_DELAY);
      });
    }
    return next();
  }

  return fetchApi('queryBalanceAndBonus').then(res => {
    try {
      const d = JSON.parse(res.body);
      if (d.retcode === 0 && d.result) {
        state.startBalance = Number(d.result.balance);
      } else {
        msgs.push(`⚠️ 查询：${d.retmsg || res.statusCode}`);
        if (isDeregistered(d.retmsg)) state.deregistered = true;
      }
    } catch (e) {
      msgs.push(`❌ 查询解析失败 (HTTP ${res.statusCode})`);
    }
    if (state.deregistered) return null;
    return fetchApi('checkIn');
  }).then(res => {
    if (state.deregistered || !res) return null;
    try {
      const d = JSON.parse(res.body);
      if (d.retcode === 0) {
        state.checkInOk = true;
        const hint = ((d.result && d.result.bonusHint) || d.retmsg || '签到成功').replace(/\n+/g, ' ');
        msgs.push(`✅ 签到：${hint}`);
      } else if (d.retcode === 200009 || (typeof d.retmsg === 'string' && d.retmsg.indexOf('已经签过到') !== -1)) {
        state.checkInAlready = true;
        msgs.push('ℹ️ 签到：今日已签过');
      } else {
        msgs.push(`⚠️ 签到：${d.retmsg || `retcode=${d.retcode}`}`);
        if (isDeregistered(d.retmsg)) state.deregistered = true;
      }
    } catch (e) {
      msgs.push(`❌ 签到解析失败 (HTTP ${res.statusCode})`);
    }
    if (state.deregistered) return null;
    return doVideoLoop(MAX_VIDEO);
  }).then(() => {
    if (state.deregistered) {
      msgs.push('🗑 该账号已注销，将从存储中移除');
      return null;
    }
    if (state.videoOk > 0) {
      const suffix = state.videoStopMsg ? `（后续停止：${state.videoStopMsg}）` : '';
      msgs.push(`🎬 视频：成功 ${state.videoOk}/${MAX_VIDEO} 次 (+${formatCoins(state.videoBonusSum)} Coins)${suffix}`);
    } else if (state.videoStopMsg) {
      msgs.push(`⏸ 视频：${state.videoStopMsg}`);
    }
    return fetchApi('queryBalanceAndBonus');
  }).then(res => {
    let allowCheckInAfterVideos = false;
    if (res) {
      try {
        const d = JSON.parse(res.body);
        if (d.retcode === 0 && d.result) {
          state.endBalance = Number(d.result.balance);
          if (!state.checkInOk && d.result.isallowcheckin === true) {
            allowCheckInAfterVideos = true;
          }
        }
      } catch (e) {}
    }
    // 兜底：若视频期间（~42s）刚好越过 24h 冷却边界，立即补签一次
    if (allowCheckInAfterVideos && !state.deregistered) {
      return fetchApi('checkIn').then(ciRes => {
        try {
          const ci = JSON.parse(ciRes.body);
          if (ci.retcode === 0) {
            state.checkInOk = true;
            state.checkInAlready = false;
            const hint = ((ci.result && ci.result.bonusHint) || ci.retmsg || '补签成功').replace(/\n+/g, ' ');
            const idx = msgs.findIndex(m => m.indexOf('ℹ️ 签到：') === 0);
            if (idx !== -1) msgs[idx] = `✅ 签到（越界补签）：${hint}`;
            else msgs.push(`✅ 签到（越界补签）：${hint}`);
            return fetchApi('queryBalanceAndBonus').then(res2 => {
              try {
                const d2 = JSON.parse(res2.body);
                if (d2.retcode === 0 && d2.result) state.endBalance = Number(d2.result.balance);
              } catch (e) {}
            });
          }
        } catch (e) {}
      }).catch(() => {});
    }
  }).then(() => {
    if (state.endBalance !== null && state.startBalance !== null) {
      const delta = state.endBalance - state.startBalance;
      const deltaStr = delta > 0 ? ` (+${formatCoins(delta)})` : '';
      msgs.push(`💰 余额：${formatCoins(state.startBalance)} → ${formatCoins(state.endBalance)} Coins${deltaStr}`);
    } else if (state.endBalance !== null) {
      msgs.push(`💰 余额：${formatCoins(state.endBalance)} Coins`);
    } else if (state.startBalance !== null) {
      msgs.push(`💰 余额：${formatCoins(state.startBalance)} Coins`);
    }
    return { text: msgs.join('\n'), state };
  }).catch(err => {
    msgs.push(`❌ 异常：${err.error || String(err)}`);
    return { text: msgs.join('\n'), state };
  });
}

if (typeof $request !== 'undefined' && $request) {
  const paramsRaw = parseRawQuery($request.url);
  const headersMap = normalizeHeaderNameMap($request.headers || {});
  let baseUA = '';
  Object.keys(headersMap).forEach(k => {
    if (k.toLowerCase() === 'user-agent') baseUA = headersMap[k];
  });

  const store = loadStore();
  const ident = accountIdentityOf(paramsRaw);

  // 查找同身份已有记录（避免版本升级/定位变动产生重复项）
  let targetId = null;
  store.order.forEach(id => {
    const acc = store.accounts[id];
    if (acc && acc.capture && acc.capture.paramsRaw && accountIdentityOf(acc.capture.paramsRaw) === ident) {
      targetId = id;
    }
  });
  if (!targetId) targetId = accountIdFromIdentity(ident);

  const now = Date.now();
  const existed = !!store.accounts[targetId];
  const prev = existed ? store.accounts[targetId] : null;
  const uaSeed = existed ? prev.uaSeed : store.order.length;
  const alias = existed ? prev.alias : `账号${store.order.length + 1}`;
  const email = safeDecodeOnce(paramsRaw.email || '');
  const appVer = safeDecodeOnce(paramsRaw.appversion || '');

  store.accounts[targetId] = {
    id: targetId,
    alias,
    email,
    uaSeed,
    baseUA,
    capture: { url: $request.url, paramsRaw, headers: headersMap },
    createdAt: existed ? prev.createdAt : now,
    updatedAt: now
  };
  if (!existed) store.order.push(targetId);
  saveStore(store);

  const total = store.order.length;
  const prevVer = existed && prev.capture && prev.capture.paramsRaw ? safeDecodeOnce(prev.capture.paramsRaw.appversion || '') : '';
  const shouldNotify = !existed || appVer !== prevVer || (now - (prev.updatedAt || 0) > 60000);
  if (shouldNotify) {
    postNotification(
      scriptName,
      existed ? '🔄 账号参数已更新' : '✅ 新账号已入库',
      `${alias}${appVer ? ` (v${appVer})` : ''}${email ? `\n📧 ${email}` : ''}\n当前账号总数：${total}`
    );
  }
  console.log(`【${scriptName}】${existed ? 'update' : 'add'} account ${targetId} (${ident})`);
  finish({});
} else {
  const store = loadStore();
  const ids = store.order.filter(id => store.accounts[id]);
  if (!ids.length) {
    postNotification(scriptName, '⚠️ 未抓到任何账号', '请先打开 PingMe App 触发自动抓取');
    finish();
  } else {
    const total = ids.length;
    const items = [];
    const deadIds = [];
    let chain = Promise.resolve();
    ids.forEach((id, idx) => {
      chain = chain.then(() => runAccount(store.accounts[id], idx, total))
        .then(r => {
          items.push(r);
          if (r.state && r.state.deregistered) deadIds.push(id);
        })
        .then(() => idx < ids.length - 1 ? sleep(ACCOUNT_GAP) : null);
    });
    chain.then(() => {
      let extra = '';
      if (deadIds.length) {
        const freshStore = loadStore();
        const removed = removeAccounts(freshStore, deadIds);
        saveStore(freshStore);
        if (removed.length) extra = `\n———\n🗑 已移除注销账号：${removed.join('、')}（剩余${freshStore.order.length}个）`;
      }

      let subtitle = `🎉 全部完成 (${total}个账号)`;
      if (total === 1 && items[0] && items[0].state) {
        const st = items[0].state;
        const ciTag = st.checkInOk ? '签到成功' : (st.checkInAlready ? '今日已签' : '签到完成');
        const gain = (st.endBalance !== null && st.startBalance !== null) ? (st.endBalance - st.startBalance) : 0;
        const balPart = st.endBalance !== null
          ? ` | 余额 ${formatCoins(st.endBalance)}${gain > 0 ? ` (+${formatCoins(gain)})` : ''}`
          : '';
        subtitle = `✅ ${ciTag} · 视频 ${st.videoOk}/${MAX_VIDEO}${balPart}`;
      }

      postNotification(scriptName, subtitle, items.map(x => x.text).join('\n———\n') + extra);
      finish();
    }).catch(err => {
      postNotification(scriptName, '❌ 任务异常', items.map(x => x.text).join('\n———\n') + '\n' + (err.error || String(err)));
      finish();
    });
  }
}
