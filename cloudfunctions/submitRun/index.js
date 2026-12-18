const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const COLLECTION = 'leaderboard_runs';

// 服务端成绩写入：身份由云上下文 openid 绑定，客户端无法伪造 playerId。
// 复核范围（结构性校验）：
//   - 字段类型与取值范围，拦截改包提交的超界数值；
//   - 单账号提交频率，防止刷榜；
//   - 关卡/波数/攻击力只升不降，与客户端原逻辑一致。
// 边界：击杀数等战斗过程数据仍来自客户端，无法在不上传战斗日志的前提下完全证伪。
//      这里把上限约束在合理区间，并配合频率限制，把作弊收益压到最低。

const MAX_STAGE = 100;
const MAX_WAVE = 100;
const MAX_KILLS_PER_SEC = 30;      // 每秒最多 30 杀，超过视为异常
const MAX_TIME_SEC = 4 * 3600;     // 单局最长 4 小时
const MIN_SUBMIT_INTERVAL_MS = 15000; // 同一账号两次提交最小间隔
const MAX_POWER = 1000000;         // 攻击力上限（含加成后的合理上界）

function clampInt(v, min, max) {
  const n = Math.floor(Number(v));
  if (!isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function progressScore(stage, wave) {
  return stage * 1000 + wave;
}

function dayKeyOf(ts) {
  const d = new Date(ts + 8 * 3600 * 1000); // 北京时间 UTC+8
  return d.toISOString().slice(0, 10);
}
function monthKeyOf(ts) {
  const d = new Date(ts + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 7);
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { ok: false, reason: 'no_openid' };

  const e = event || {};
  const kills = clampInt(e.kills, 0, 200000);
  const time = clampInt(e.timeSec, 0, MAX_TIME_SEC);
  const stage = clampInt(e.stage, 0, MAX_STAGE);
  const wave = clampInt(e.wave, 0, MAX_WAVE);
  const power = clampInt(e.power, 0, MAX_POWER);
  const speed = [1, 2, 3, 4, 5, 6, 7, 8].includes(Math.floor(Number(e.speed))) ? Math.floor(Number(e.speed)) : 1;

  // 击杀速率校验：超过上限直接拒绝，避免「一秒十万杀」这类明显改包
  if (kills > 0 && time > 0 && kills / time > MAX_KILLS_PER_SEC) {
    return { ok: false, reason: 'rate_limit' };
  }
  const nickname = String(e.nickname || '').slice(0, 16);
  const avatarUrl = String(e.avatarUrl || '').slice(0, 512);
  if (!nickname) return { ok: false, reason: 'no_nickname' };

  const at = Date.now();
  const playerId = OPENID;
  const col = db.collection(COLLECTION);

  // 频率限制：查最近一条提交时间
  const recent = await col.where({ playerId }).orderBy('at', 'desc').limit(1).get();
  const last = recent.data && recent.data[0];
  if (last && Number(last.at) > 0 && at - Number(last.at) < MIN_SUBMIT_INTERVAL_MS) {
    return { ok: false, reason: 'too_frequent' };
  }

  const dayKey = dayKeyOf(at);
  const monthKey = monthKeyOf(at);
  const stageScore = progressScore(stage, wave);

  if (!last) {
    await col.add({ data: {
      playerId, nickname, avatarUrl, kills, time, speed, stage, wave, stageScore, power, at,
      dayKey, dayKills: kills, dayTime: time, daySpeed: speed,
      monthKey, monthKills: kills, monthTime: time, monthSpeed: speed,
    }});
    return { ok: true };
  }

  const data = { nickname, avatarUrl, at, dayKey, monthKey };
  const oldStage = clampInt(last.stage, 0, MAX_STAGE);
  const oldWave = clampInt(last.wave, 0, MAX_WAVE);
  const oldStageScore = Math.max(Number(last.stageScore) || 0, progressScore(oldStage, oldWave));
  if (stageScore > oldStageScore) {
    data.stage = stage; data.wave = wave; data.stageScore = stageScore;
  } else if (oldStageScore > 0 && !(Number(last.stageScore) > 0)) {
    data.stageScore = oldStageScore;
  }
  if (power > 0) data.power = Math.max(Number(last.power) || 0, power);

  const oldKills = Number(last.kills) || 0;
  const oldTime = Number(last.time) || 0;
  if (kills > oldKills || (kills === oldKills && time > oldTime)) {
    data.kills = kills; data.time = time; data.speed = speed;
  }
  const sameDay = last.dayKey === dayKey;
  const oldDayKills = sameDay ? (Number(last.dayKills) || 0) : -1;
  const oldDayTime = sameDay ? (Number(last.dayTime) || 0) : -1;
  data.dayKills = sameDay ? Math.max(oldDayKills, kills) : kills;
  if (!sameDay || kills > oldDayKills || (kills === oldDayKills && time > oldDayTime)) {
    data.dayTime = time; data.daySpeed = speed;
  }
  const sameMonth = last.monthKey === monthKey;
  const oldMonthKills = sameMonth ? (Number(last.monthKills) || 0) : -1;
  const oldMonthTime = sameMonth ? (Number(last.monthTime) || 0) : -1;
  data.monthKills = sameMonth ? Math.max(oldMonthKills, kills) : kills;
  if (!sameMonth || kills > oldMonthKills || (kills === oldMonthKills && time > oldMonthTime)) {
    data.monthTime = time; data.monthSpeed = speed;
  }

  await col.doc(last._id).update({ data });
  return { ok: true };
};
