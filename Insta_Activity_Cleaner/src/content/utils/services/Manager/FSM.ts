import { IState, Transition, StateAPI, ManagerEvent, StateManagerOptions, StateId } from "@content/utils/services/Manager/index";
import { createLogger } from "@content/logger";

const log = createLogger("FSM");

class EventBus {
    private map = new Map<string, Array<(data?: any) => void>>();

    on(type: string, fn: (data?: any) => void): () => void {
        const arr = this.map.get(type) ?? [];

        arr.push(fn);
        this.map.set(type, arr);
        return () => this.off(type, fn);
    }

    off(type: string, fn: (data?: any) => void): void {
        const arr = this.map.get(type) ?? [];
        this.map.set(type, arr.filter(f => f !== fn));
    }

    emit(type: string, data?: any): void {
        const arr = this.map.get(type) ?? [];
        for (const fn of arr) {
            try { fn(data); } catch (e) {
                log.debug("EventBus.emit handler error:", e);
            }
        }
    }
}

export abstract class FSM<TCtx = unknown> {
    protected readonly states = new Map<StateId, IState<TCtx>>();
    protected current: IState<TCtx> | null = null;
    protected currentId: StateId | null = null;
    protected running = false;
    protected readonly data = new Map<string, any>();
    protected readonly bus = new EventBus();
    protected tickMs: number;
    protected ctx: TCtx;

    private pendingTransition: Transition | null = null;
    private api: StateAPI<TCtx>;

    constructor(opts: StateManagerOptions<TCtx> = {}) {
        this.ctx = opts.ctx ?? ({} as TCtx);
        this.tickMs = opts.tickMs ?? 60;
        this.currentId = opts.initial ?? null;


        this.api = Object.freeze({
            get: <K = any>(k: string, def?: K) =>
                (this.data.has(k) ? this.data.get(k) : def) as K,
            set: <K = any>(k: string, v: K) => {
                this.data.set(k, v);
            },
            go: (to: StateId, payload?: any, reason?: string) => {
                this.requestTransition({ to, payload, reason });
            },
            stop: (reason?: string) => this.stop(reason),
            sleep: (ms: number) => new Promise<void>(r => setTimeout(r, ms)),
            now: () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()),
            on: (t: string, fn: (data?: any) => void) => this.bus.on(t, fn),
            emit: (t: string, d?: any) => this.bus.emit(t, d),
            ctx: this.ctx
        });
    }

    addState (state: IState<TCtx>): this {
        this.states.set(state.id, state);
        return this;
    }

    setInitial (id: StateId): this {
        this.currentId = id;
        return this;
    }

    onEvent(fn: (e: ManagerEvent) => void): () => void {
        return this.bus.on('manager:event', (e) => fn(e as ManagerEvent));
    }

    protected emitEvent(e: ManagerEvent): void {
        this.bus.emit('manager:event', e);
    }

    async start(initial?: StateId): Promise<void> {
        if (this.running) {
            log.debug("FSM.start skipped: already running");
            return;
        }

        const first = initial ?? this.currentId;
        if (!first) throw new Error("FSM.start: no initial state set");

        this.running = true;
        await this.switchTo(first, undefined, "initial");
        this.emitEvent({ type: 'start', state: first });
        this.loop();
    }

    async stop(reason?: string): Promise<void> {
        if (!this.running) {
            log.debug("FSM.stop skipped: not running");
            return;
        }
        log.debug(`FSM.stop initiated: ${reason ?? 'none'}`)
        this.running = false;
        const curr = this.current;
        this.current = null;
        const prevId = this.currentId;
        this.currentId = null;
        this.pendingTransition = null;

        try{
            if (curr?.exit) await curr.exit(this.api, reason);
        } finally {
            this.emitEvent( {type: 'stop', reason});
            this.emitEvent( {type: 'transition', from: prevId, to: "null", reason: "stopped"});
            log.debug(`FSM.stop success: ${reason ?? 'none'}`)
        }
    }

    snapshot(): { currentId: StateId | null; running: boolean } {
        return { currentId: this.currentId, running: this.running };
    }

    protected requestTransition(t: Transition): void {
        this.pendingTransition = t;
    }

    private async loop(): Promise<void> {
        while (this.running) {

            try {
                

                const ret = await this.current?.tick?.(this.api);

                let tr: Transition | null = null;
                if (typeof ret === 'string') {
                    tr = { to: ret };
                } else if (ret && (ret as Transition).to) {
                    tr = ret as Transition;
                } else if (this.pendingTransition) {
                    tr = this.pendingTransition;
                }

                this.pendingTransition = null;
                
                if (tr) {
                    await this.switchTo(tr.to, tr.payload, tr.reason);
                }
            } catch (e) {
                this.emitEvent( {type: 'error', error: e});
                log.debug("FSM loop error:", e);
            }

            await new Promise<void>(r => setTimeout(r, this.tickMs));

        }
    }

    private async switchTo(id: StateId, payload?: any, reason?: string): Promise<void> {
        const next = this.states.get(id);
        if (!next) {
            log.debug("FSM.switchTo: unknown state:", id);
            throw new Error(`FSM.switchTo: unknown state: ${id}`);
        }

        if (this.current?.exit) {
            await this.current.exit(this.api, reason);
        }   

        const prev = this.currentId ?? null;
        this.current = next;
        this.currentId = id;
        this.emitEvent( {type: 'transition', from: prev, to: id, reason});

        let ret: void | Transition | StateId | undefined;
        if (next.enter) ret = await next.enter(this.api, payload);

        let tr: Transition | null = null
        if (typeof ret === 'string') tr = { to: ret}
        else if (ret && (ret as Transition).to) tr = ret as Transition;

        if (!tr && this.pendingTransition){
            tr = this.pendingTransition;
            this.pendingTransition = null;
        }

        if (tr){
            await this.switchTo(tr.to, tr.payload, tr.reason ?? 'enter');
        }
    }
 }
