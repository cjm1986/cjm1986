// 单元测试用的最小 cc 桩：SaveData 只需要 sys.localStorage。
const store = new Map<string, string>();

export const sys = {
    localStorage: {
        getItem(key: string): string | null {
            return store.has(key) ? store.get(key)! : null;
        },
        setItem(key: string, value: string): void {
            store.set(key, String(value));
        },
        removeItem(key: string): void {
            store.delete(key);
        },
        clear(): void {
            store.clear();
        },
        get length(): number {
            return store.size;
        },
        key(index: number): string | null {
            return Array.from(store.keys())[index] ?? null;
        },
    },
};
