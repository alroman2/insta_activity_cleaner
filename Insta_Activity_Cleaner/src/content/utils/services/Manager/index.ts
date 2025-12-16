export type StateId = string;
export type MaybePromise<T> = T | Promise<T>;
export type ManagerEvent = 
    | {type: 'start', state: StateId}
    | {type: 'transition', from: StateId | null, to: StateId, reason?: string}
    | {type: 'stop', state?: StateId, reason?: string}
    | {type: 'error', error: unknown}


export interface IState<TCtx = unknown, TEnterPayload = any> {
  id: StateId;
  enter?(api: StateAPI<TCtx>, payload?: TEnterPayload): MaybePromise<void> | Transition | StateId;
  /**
   * Return:
   *  - void  -> stay in current state
   *  - string -> transition to that state id
   *  - Transition -> transition with payload/reason
   */
  tick?(api: StateAPI<TCtx>): MaybePromise<void | Transition | StateId>;
  exit?(api: StateAPI<TCtx>, reason?: string): MaybePromise<void>;
}

export interface Transition<Tpayload=any> {
    to: StateId;
    payload?: Tpayload;
    reason?: string;
}

export interface StateAPI <TCtx = unknown> {
    get<K = any>(key: string, def?: K): K;
    set<K = any>(key: string, val: K): void;

    go(to: StateId, payload?: any, reason?: string): void;
    stop(reason?: string): void;

    sleep(ms: number): Promise<void>;
    now(): number;

    on(type: string, fn: (data?: any) => void): () => void;
    emit(type: string, data?: any): void;

    readonly ctx: TCtx;

}

export interface StateManagerOptions<TCtx = unknown> {
    initial?: StateId;
    ctx?: TCtx;
    tickMs?: number;
}



