// 激励视频广告位：先留空，填上 adUnitId 后自动启用。
// 为空 / 非微信环境 / 加载失败时一律按「未获得」返回，由调用方给提示。
export const REWARDED_AD_UNIT_RESULT = '';
export const REWARDED_AD_UNIT_REVIVE = '';

export type RewardedAdResult = 'completed' | 'not_completed' | 'unavailable';

const adCache: Record<string, any> = {};

function adOf(adUnitId: string): any {
    const w = (globalThis as any).wx;
    if (!w || typeof w.createRewardedVideoAd !== 'function') return null;
    if (!adCache[adUnitId]) {
        try {
            adCache[adUnitId] = w.createRewardedVideoAd({ adUnitId });
        } catch (e) {
            return null;
        }
    }
    return adCache[adUnitId] || null;
}

// 播放一次激励视频：只有完整看完才返回 completed
export function showRewardedAd(adUnitId: string): Promise<RewardedAdResult> {
    if (!adUnitId) return Promise.resolve('unavailable');
    const ad = adOf(adUnitId);
    if (!ad) return Promise.resolve('unavailable');

    return new Promise<RewardedAdResult>(resolve => {
        let done = false;
        const finish = (r: RewardedAdResult): void => {
            if (done) return;
            done = true;
            try {
                ad.offClose(onClose);
                ad.offError(onError);
            } catch (e) { /* 旧版本可能没有 off 接口 */ }
            resolve(r);
        };
        const onClose = (res: any): void => {
            // 严格判定：只有明确 res.isEnded === true 才算完整观看；
            // 老版本回调没有 isEnded 或返回 false 时一律按未完成，不发奖励。
            const ended = !!res && res.isEnded === true;
            finish(ended ? 'completed' : 'not_completed');
        };
        const onError = (): void => finish('unavailable');
        try {
            ad.onClose(onClose);
            ad.onError(onError);
        } catch (e) {
            resolve('unavailable');
            return;
        }

        // show 失败时重新 load 一次再 show；仍失败才算不可用
        const attempt = (retry: boolean): void => {
            let p: any;
            try {
                p = ad.show();
            } catch (e) {
                p = Promise.reject(e);
            }
            Promise.resolve(p).catch(() => {
                let lp: any;
                try {
                    lp = ad.load();
                } catch (e) {
                    lp = Promise.reject(e);
                }
                Promise.resolve(lp)
                    .then(() => {
                        try {
                            return ad.show();
                        } catch (e) {
                            return Promise.reject(e);
                        }
                    })
                    .catch(() => {
                        if (retry) attempt(false);
                        else finish('unavailable');
                    });
            });
        };
        attempt(true);
    });
}
