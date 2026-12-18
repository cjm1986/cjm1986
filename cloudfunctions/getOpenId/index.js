const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

// 获取调用者的 openid。微信云函数从上下文直接拿到 openid，
// 客户端无法伪造，因此用它替代本地随机 ID 作为排行榜玩家标识。
exports.main = async (event, context) => {
  const { OPENID } = cloud.getWXContext();
  return {
    openid: OPENID || '',
  };
};
