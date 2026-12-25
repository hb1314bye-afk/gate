/**
 * Loon 单节点带宽测试（Surge 同款 Apple CDN 多并发测速）
 * - 使用与 Surge 相同的测试源：https://mensura.cdn-apple.com/api/v1/gm/large
 * - 采用 HTTP 206 Range 分片拉流并即时释放缓冲，严格控制在 iOS NetworkExtension 50MB 内存红线内
 * - 长按任意节点 / 节点详情页运行「带宽测试」即可直接测该节点，无需切换当前节点
 */

const TEST_URL = "https://mensura.cdn-apple.com/api/v1/gm/large";

function parseArgs() {
  let concurrency = 4;
  let duration = 10;
  let chunkKB = 1024;

  if (typeof $argument !== "undefined" && $argument !== null) {
    if (typeof $argument === "object") {
      if ($argument.concurrency) concurrency = parseInt($argument.concurrency, 10);
      if ($argument.duration) duration = parseInt($argument.duration, 10);
      if ($argument.chunkKB) chunkKB = parseInt($argument.chunkKB, 10);
    } else if (typeof $argument === "string") {
      const s = $argument.trim();
      if (s.indexOf("=") !== -1) {
        s.split("&").forEach(function (kv) {
          const idx = kv.indexOf("=");
          if (idx > 0) {
            const k = kv.slice(0, idx).trim();
            const v = parseInt(kv.slice(idx + 1).trim(), 10);
            if (!isNaN(v)) {
              if (k === "concurrency") concurrency = v;
              else if (k === "duration") duration = v;
              else if (k === "chunkKB") chunkKB = v;
            }
          }
        });
      } else {
        const cleaned = s.replace(/^\[|\]$/g, "");
        const parts = cleaned.split(",").map(function (x) {
          return parseInt(x.trim(), 10);
        });
        if (!isNaN(parts[0])) concurrency = parts[0];
        if (!isNaN(parts[1])) duration = parts[1];
        if (!isNaN(parts[2])) chunkKB = parts[2];
      }
    }
  }

  concurrency = Math.min(6, Math.max(1, isNaN(concurrency) ? 4 : concurrency));
  duration = Math.min(15, Math.max(3, isNaN(duration) ? 10 : duration));
  chunkKB = Math.min(2048, Math.max(256, isNaN(chunkKB) ? 1024 : chunkKB));

  // 内存安全保护：在途缓冲总上限 <= 6MB，防止触发 iOS NetworkExtension 50MB OOM
  while (concurrency * chunkKB > 6144 && chunkKB > 512) {
    chunkKB = Math.floor(chunkKB / 2);
  }

  return {
    concurrency: concurrency,
    durationSec: duration,
    durationMs: duration * 1000,
    chunkBytes: chunkKB * 1024
  };
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function formatRate(bytesPerSec) {
  const mbps = (bytesPerSec * 8) / 1e6;
  let rateStr;
  if (bytesPerSec >= 1e6) {
    rateStr = (bytesPerSec / 1e6).toFixed(2) + " MB/s";
  } else {
    rateStr = Math.round(bytesPerSec / 1e3) + " KB/s";
  }
  return rateStr + " (" + mbps.toFixed(2) + " Mbps)";
}

function formatTotalBytes(bytes) {
  if (bytes >= 1e6) {
    return (bytes / 1e6).toFixed(1) + " MB (" + bytes + " B)";
  }
  return (bytes / 1e3).toFixed(1) + " KB (" + bytes + " B)";
}

const env = typeof $environment !== "undefined" && $environment ? $environment : {};
const params = env.params || {};
const nodeName = params.node || (params.nodeInfo && params.nodeInfo.name) || "";
const displayNode = nodeName || "当前默认策略";

const cfg = parseArgs();
const startMs = Date.now();
const secBytes = new Array(cfg.durationSec).fill(0);
let totalBytes = 0;
let lastDoneMs = startMs;
let completedChunks = 0;
let errorCount = 0;
let lastError = "";
let active = 0;
let stopped = false;
let finished = false;
let chunkSeq = 0;

function finish() {
  if (finished) return;
  finished = true;

  const endMs = Math.max(lastDoneMs, startMs + 100);
  const elapsedSec = Math.max(0.1, (endMs - startMs) / 1000);
  const measuredSec = Math.min(cfg.durationSec, Math.max(1, Math.ceil(elapsedSec)));

  if (totalBytes === 0) {
    const errText = lastError || "请求超时或节点不可用";
    const plainErr =
      "Start download speed test for: " + displayNode + "\n" +
      "Test URL: " + TEST_URL + "\n" +
      "Failed: " + errText;
    console.log(plainErr);
    $done({
      title: "带宽测试",
      message: plainErr,
      htmlMessage:
        '<div style="font-family: Menlo, monospace; font-size: 13px; text-align: left; line-height: 1.55;">' +
        '<b>节点：</b><font color="#0A84FF">' + escapeHtml(displayNode) + '</font><br>' +
        '<font color="#FF453A"><b>❌ 测速失败</b></font><br>' +
        escapeHtml(errText) +
        '</div>'
    });
    return;
  }

  const avgBps = totalBytes / elapsedSec;
  const activeSecs = secBytes.slice(0, measuredSec).filter(function (v) { return v > 0; });
  const sorted = activeSecs.slice().sort(function (a, b) { return a - b; });
  const medBps = sorted.length
    ? (sorted.length % 2
        ? sorted[(sorted.length - 1) >> 1]
        : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)
    : avgBps;
  const peakBps = sorted.length ? sorted[sorted.length - 1] : avgBps;

  const plainLines = [
    "Start download speed test for: " + displayNode,
    "Test URL: " + TEST_URL,
    "Concurrency: " + cfg.concurrency + ". Maximum duration: " + cfg.durationSec + "s."
  ];
  const htmlLines = [
    '<b>Start download speed test for:</b> <font color="#0A84FF">' + escapeHtml(displayNode) + '</font>',
    '<font color="#8E8E93">Test URL: ' + TEST_URL + '</font>',
    '<font color="#8E8E93">Concurrency: ' + cfg.concurrency + '. Maximum duration: ' + cfg.durationSec + 's.</font>'
  ];

  for (let s = 0; s < cfg.durationSec; s++) {
    const label = s.toFixed(2) + "-" + (s + 1).toFixed(2) + " sec: ";
    const rate = formatRate(secBytes[s]);
    plainLines.push(label + rate);
    htmlLines.push(label + rate);
  }

  plainLines.push("Total bytes: " + formatTotalBytes(totalBytes));
  plainLines.push("Avg: " + formatRate(avgBps));
  plainLines.push("Median: " + formatRate(medBps));
  plainLines.push("Peak: " + formatRate(peakBps));

  htmlLines.push("<br><b>Total bytes:</b> " + formatTotalBytes(totalBytes));
  htmlLines.push('<b><font color="#34C759">Avg: ' + formatRate(avgBps) + '</font></b>');
  htmlLines.push('<b><font color="#30D158">Median: ' + formatRate(medBps) + '</font></b>');
  htmlLines.push('<b><font color="#FF9F0A">Peak: ' + formatRate(peakBps) + '</font></b>');

  if (errorCount > 0) {
    const warn = "Errors: " + errorCount + " (chunks ok: " + completedChunks + ")";
    plainLines.push(warn);
    htmlLines.push('<font color="#8E8E93">' + warn + '</font>');
  }

  const plainText = plainLines.join("\n");
  console.log(plainText);

  $done({
    title: "带宽测试",
    message: plainText,
    htmlMessage:
      '<div style="font-family: Menlo, monospace; font-size: 12.5px; text-align: left; line-height: 1.5;">' +
      htmlLines.join("<br>") +
      "</div>"
  });
}

function launchWorker() {
  if (stopped) return;
  const now = Date.now();
  if (now - startMs >= cfg.durationMs) {
    stopped = true;
    if (active === 0) finish();
    return;
  }

  active++;
  // 在 Apple 500MB 测试文件前 200 个切片区间轮询 Range，避免缓存命中
  const startByte = ((chunkSeq++) % 200) * cfg.chunkBytes;
  const endByte = startByte + cfg.chunkBytes - 1;
  const tReq = now;

  const reqOpts = {
    url: TEST_URL,
    headers: {
      Range: "bytes=" + startByte + "-" + endByte,
      "Cache-Control": "no-cache"
    },
    "binary-mode": true,
    timeout: 10000
  };
  if (nodeName) {
    reqOpts.node = nodeName;
  }

  $httpClient.get(reqOpts, function (err, resp, data) {
    const tDone = Date.now();
    const ok = !err && resp && (resp.status === 206 || resp.status === 200) && data;
    const n = ok ? (data.byteLength || data.length || 0) : 0;
    data = null; // 立即解除引用释放缓冲

    if (n > 0) {
      totalBytes += n;
      completedChunks++;
      if (tDone > lastDoneMs) lastDoneMs = tDone;

      // 按请求耗时区间 [tReq, tDone] 线性分摊到每秒统计桶
      const a = Math.max(0, tReq - startMs);
      const b = Math.min(cfg.durationMs, tDone - startMs);
      const span = Math.max(1, tDone - tReq);
      for (let s = 0; s < cfg.durationSec; s++) {
        const s0 = s * 1000;
        const s1 = (s + 1) * 1000;
        const ov = Math.max(0, Math.min(b, s1) - Math.max(a, s0));
        if (ov > 0) secBytes[s] += n * (ov / span);
      }
    } else {
      errorCount++;
      if (err) lastError = String(err);
      else if (resp) lastError = "HTTP " + resp.status;
    }

    active--;
    if (!stopped && tDone - startMs < cfg.durationMs) {
      launchWorker();
    } else {
      stopped = true;
      if (active === 0) finish();
    }
  });
}

// 兜底定时器：到时长后最多再等 2.5s 收尾在途分片
setTimeout(function () {
  stopped = true;
  finish();
}, cfg.durationMs + 2500);

for (let i = 0; i < cfg.concurrency; i++) {
  launchWorker();
}
