const inflight = new Map<number, { label: string; since: number }>();
let seq = 0;

export function trace<T>(label: string, work: Promise<T>): Promise<T> {
    const id = ++seq;
    inflight.set(id, { label, since: Math.round(performance.now()) });

    const timer = setTimeout(() => {
        console.warn(`[trace] stuck: ${label}`);
        console.table([...inflight.values()]);
    }, 5000);

    const done = (): void => {
        clearTimeout(timer);
        inflight.delete(id);
    };
    work.then(done, done);

    return work;
}
