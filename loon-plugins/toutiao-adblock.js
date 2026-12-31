/*
 * 今日头条去开屏广告脚本
 * 作用：
 * 1. 清空 /api/ad/splash/* 返回的开屏广告列表与排期队列（覆盖本地缓存），拉长静默期与展示间隔
 * 2. 将 /api/coldstart/* 中的 no_ad_expire_time 延长至 2099 年
 */
(function () {
  const url = ($request && $request.url) || "";
  const body = $response && $response.body;
  if (!body || typeof body !== "string") {
    $done({});
    return;
  }

  let obj;
  try {
    obj = JSON.parse(body);
  } catch (e) {
    $done({});
    return;
  }

  let changed = false;

  if (/\/api\/ad\/splash\//i.test(url)) {
    if (obj && obj.data && typeof obj.data === "object") {
      const d = obj.data;
      d.splash = [];
      d.splash_list = [];
      d.show_queue = [];
      d.no_change_show_list = false;
      d.show_limit = 0;
      d.concurrent_downloads = 0;
      d.is_need_ack = false;
      d.splash_interval = 86400;
      d.leave_interval = 86400;
      d.splash_load_interval = 86400;
      d.penalty_period = [1700000000, 4102416000];
      d.realtime_v1_preload_config = null;
      d.period_first_map = null;
      changed = true;
    }
  } else if (/\/api\/coldstart\//i.test(url)) {
    if (obj && obj.data && typeof obj.data === "object") {
      if (!obj.data.cold_strategy || typeof obj.data.cold_strategy !== "object") {
        obj.data.cold_strategy = {};
      }
      obj.data.cold_strategy.no_ad_expire_time = 4102416000;
      changed = true;
    }
  }

  if (changed) {
    $done({ body: JSON.stringify(obj) });
  } else {
    $done({});
  }
})();
