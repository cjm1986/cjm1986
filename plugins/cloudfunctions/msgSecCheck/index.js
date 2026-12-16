// 微信云函数：昵称内容安全检测（msgSecCheck）
// 部署位置：微信开发者工具 -> 云开发 -> 云函数 msgSecCheck
// 权限：config.json 已声明 security.msgSecCheck openapi 权限
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

exports.main = async (event) => {
    const content = typeof event.content === 'string' ? event.content.trim() : '';
    if (!content) {
        return { ok: false, code: 'EMPTY_CONTENT', msg: '内容为空' };
    }
    if (content.length > 2500) {
        return { ok: false, code: 'CONTENT_TOO_LONG', msg: '内容过长' };
    }

    const { OPENID } = cloud.getWXContext();
    if (!OPENID) {
        return { ok: false, code: 'NO_OPENID', msg: '无法获取用户身份' };
    }

    const scene = Number(event.scene) || 1; // 1=资料（昵称）
    try {
        const res = await cloud.openapi.security.msgSecCheck({
            openid: OPENID,
            scene,
            version: 2,
            content,
        });
        const result = res && res.result ? res.result : null;
        // 没有 suggest 视为接口异常，交给客户端按“暂不可用”拦截，不能默认放行
        if (!result || !result.suggest) {
            return { ok: false, code: 'EMPTY_RESULT', msg: 'msgSecCheck returned no result' };
        }
        return {
            ok: true,
            suggest: result.suggest,
            label: String(result.label || ''),
            errCode: res && res.errCode,
        };
    } catch (e) {
        const code = Number(e && (e.errCode || e.errcode || e.code)) || 0;
        const msg = String((e && (e.errMsg || e.errmsg || e.message)) || 'msgSecCheck failed');
        // 87014：内容含违规，按 risky 返回，客户端统一拦截
        if (code === 87014) {
            return { ok: true, suggest: 'risky', label: '87014', errCode: code };
        }
        // 额度/鉴权/网络等异常：交给客户端按“暂不可用”拦截并提示稍后再试
        console.warn('[msgSecCheck] call failed', code, msg);
        return { ok: false, code: String(code || 'CALL_FAIL'), msg };
    }
};
