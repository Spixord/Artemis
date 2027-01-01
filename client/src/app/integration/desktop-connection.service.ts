import { computed, inject, Injectable, signal } from '@angular/core';
import { Observable, Subject } from 'rxjs';

import {
    ClientHelloMessage,
    ClientRequestMessage,
    decodeFrame,
    DESKTOP_PROTOCOL_VERSION,
    DesktopConnectionState,
    DesktopRuntimeEvent,
    DesktopRuntimeInfo,
    encodeFrame,
    ServerMessage,
} from './desktop-protocol';
import { WasmSceneApiService } from '@services/core/wasm/api/wasm-scene-api.service';

const RUNTIME_WS_URL = 'ws://127.0.0.1:43127/v1/session';
const HANDSHAKE_TIMEOUT_MS = 10_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const RECONNECT_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const;

const RUNTIME_LAUNCH_URL = 'spixord://launch';
const LINK_URL = '/oidc/link/';
const LAUNCH_WAIT_MS = 120_000; // first launch includes the user signing in
const LAUNCH_POLL_MS = 1_500;

type RequestResult<T = unknown> = { payload: T; body: Uint8Array<ArrayBuffer> | null };

type PendingRequest = {
    resolve: (value: RequestResult) => void;
    reject: (reason: Error) => void;
    timeoutHandle: ReturnType<typeof setTimeout>;
};

@Injectable({ providedIn: 'root' })
export class DesktopConnectionService {
    readonly state = signal<DesktopConnectionState>('disconnected');
    readonly isConnected = computed(() => this.state() === 'connected');
    readonly runtimeInfo = signal<DesktopRuntimeInfo | null>(null);
    readonly lastError = signal<string | null>(null);

    private readonly eventSubject = new Subject<DesktopRuntimeEvent>();
    readonly events$: Observable<DesktopRuntimeEvent> = this.eventSubject.asObservable();

    private socket: WebSocket | null = null;
    private wanted = false;
    private clientInstanceId = crypto.randomUUID();
    private manualDisconnect = false;
    private hasConnectedOnce = false;
    private reconnectAttempt = 0;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private connectPromise: Promise<void> | null = null;
    private readonly pendingRequests = new Map<string, PendingRequest>();

    private readonly sceneApiService = inject(WasmSceneApiService);

    /** Connects to the local runtime using the pairing token shown in its terminal. */
    connect(): Promise<void> {
        if (this.state() === 'connected') {
            return Promise.resolve();
        }

        if (this.state() === 'connected') {
            return Promise.resolve();
        }

        if (this.state() === 'connecting' && this.connectPromise) {
            return this.connectPromise;
        }

        this.clearReconnectTimer();
        this.manualDisconnect = false;
        this.hasConnectedOnce = false;
        this.reconnectAttempt = 0;

        // A user may enter a fresh token while an automatic retry is in flight
        // (for example, after restarting the runtime). Retire that old socket first.
        const previousSocket = this.socket;
        this.socket = null;
        if (previousSocket && previousSocket.readyState < WebSocket.CLOSING) {
            previousSocket.close(1000, 'Replacing runtime pairing session');
        }

        this.rejectAllPending('Starting a new desktop runtime session.');
        this.runtimeInfo.set(null);
        this.wanted = true;
        this.clientInstanceId = crypto.randomUUID();
        this.lastError.set(null);

        const attempt = this.openSocket(false);
        this.connectPromise = attempt;
        void attempt
            .finally(() => {
                if (this.connectPromise === attempt) {
                    this.connectPromise = null;
                }
            })
            .catch(() => {
                // The caller receives the original rejection. This catch prevents an
                // unhandled rejection from the Promise returned by finally().
            });

        return attempt;
    }

    /** Sends a request and resolves with the response payload. */
    request<T = unknown>(command: string, payload: unknown = {}, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS): Promise<T> {
        return this.send<T>(command, payload, null, timeoutMs).then((result) => result.payload);
    }

    /** Sends a request carrying a binary body; resolves with the payload and the binary response body. */
    requestBinary<T = unknown>(
        command: string,
        payload: unknown,
        body: Uint8Array,
        timeoutMs: number,
    ): Promise<{ payload: T; body: Uint8Array<ArrayBuffer> }> {
        return this.send<T>(command, payload, body, timeoutMs).then((result) => ({
            payload: result.payload,
            body: result.body ?? new Uint8Array(0),
        }));
    }

    private send<T>(
        command: string,
        payload: unknown,
        body: Uint8Array | null,
        timeoutMs: number,
    ): Promise<RequestResult<T>> {
        const socket = this.socket;
        if (!socket || socket.readyState !== WebSocket.OPEN) {
            return Promise.reject(new Error('The desktop runtime is not connected.'));
        }

        const requestId = crypto.randomUUID();
        const message: ClientRequestMessage = {
            type: 'request',
            request_id: requestId,
            command,
            payload,
        };

        return new Promise<RequestResult<T>>((resolve, reject) => {
            const timeoutHandle = setTimeout(() => {
                this.pendingRequests.delete(requestId);
                reject(new Error(`Runtime request timed out: ${command}`));
            }, timeoutMs);

            this.pendingRequests.set(requestId, {
                resolve: (value) => resolve(value as RequestResult<T>),
                reject,
                timeoutHandle,
            });

            try {
                socket.send(body ? encodeFrame(message, body) : JSON.stringify(message));
            } catch (error) {
                clearTimeout(timeoutHandle);
                this.pendingRequests.delete(requestId);
                reject(error instanceof Error ? error : new Error('Failed to send runtime request.'));
            }
        });
    }

    /** Closes the connection and disables automatic reconnection. */
    disconnect(): void {
        this.manualDisconnect = true;
        this.hasConnectedOnce = false;
        this.wanted = false;
        this.clearReconnectTimer();

        const socket = this.socket;
        this.socket = null;
        this.state.set('disconnected');
        this.runtimeInfo.set(null);
        this.rejectAllPending('Disconnected from the desktop runtime.');

        if (socket && socket.readyState < WebSocket.CLOSING) {
            socket.close(1000, 'Artemis disconnected');
        }
    }

    private openSocket(isReconnect: boolean): Promise<void> {
        this.state.set(isReconnect ? 'reconnecting' : 'connecting');

        let socket: WebSocket;
        try {
            socket = new WebSocket(RUNTIME_WS_URL);
        } catch (error) {
            this.state.set('disconnected');
            return Promise.reject(
                error instanceof Error ? error : new Error('Could not create the runtime WebSocket.'),
            );
        }

        socket.binaryType = 'arraybuffer';
        this.socket = socket;

        return new Promise<void>((resolve, reject) => {
            let handshakeSettled = false;
            let opened = false;

            const handshakeTimer = setTimeout(() => {
                failHandshake(new Error('Timed out waiting for the runtime handshake.'));
                socket.close();
            }, HANDSHAKE_TIMEOUT_MS);

            const failHandshake = (error: Error): void => {
                if (handshakeSettled) {
                    return;
                }
                handshakeSettled = true;
                clearTimeout(handshakeTimer);
                this.lastError.set(error.message);
                reject(error);
            };

            socket.onopen = (): void => {
                opened = true;
                void this.sendHello(socket).catch((error: unknown) => {
                    failHandshake(error instanceof Error ? error : new Error('Could not start the runtime handshake.'));
                    socket.close();
                });
            };

            socket.onmessage = (event: MessageEvent<unknown>): void => {
                if (event.data instanceof ArrayBuffer) {
                    const { header, body } = decodeFrame(event.data);
                    const frame = header as ServerMessage;

                    if (frame.type === 'response') {
                        this.resolvePendingRequest(frame.request_id, frame, body);
                    }
                    return;
                }

                if (typeof event.data !== 'string') {
                    this.lastError.set('The runtime sent an unsupported non-text frame.');
                    return;
                }

                let message: ServerMessage;
                try {
                    message = JSON.parse(event.data) as ServerMessage;
                } catch {
                    this.lastError.set('The runtime sent invalid JSON.');
                    return;
                }

                if (message.type === 'hello_ack') {
                    if (message.protocol_version !== DESKTOP_PROTOCOL_VERSION) {
                        const error = new Error(
                            `Protocol mismatch. Artemis uses ${DESKTOP_PROTOCOL_VERSION}; runtime uses ${message.protocol_version}.`,
                        );
                        failHandshake(error);
                        socket.close(1002, 'Protocol version mismatch');
                        return;
                    }

                    if (!handshakeSettled) {
                        handshakeSettled = true;
                        clearTimeout(handshakeTimer);
                        this.hasConnectedOnce = true;
                        this.reconnectAttempt = 0;
                        this.lastError.set(null);
                        this.state.set('connected');
                        this.runtimeInfo.set({
                            runtimeVersion: message.runtime_version,
                            runtimeInstanceId: message.runtime_instance_id,
                            sessionId: message.session_id,
                            capabilities: message.capabilities,
                        });
                        resolve();
                    }
                    return;
                }

                if (message.type === 'event') {
                    this.eventSubject.next({ name: message.name, payload: message.payload });
                    return;
                }

                if (message.type === 'response') {
                    this.resolvePendingRequest(message.request_id, message);
                }
            };

            socket.onerror = (): void => {
                const error = new Error(
                    'Could not reach the local runtime. Check that it is running and that the Artemis origin is allowed.',
                );
                this.lastError.set(error.message);
                failHandshake(error);
            };

            socket.onclose = (event: CloseEvent): void => {
                clearTimeout(handshakeTimer);
                if (!handshakeSettled) {
                    failHandshake(
                        new Error(`Runtime connection closed before the handshake completed (code ${event.code}).`),
                    );
                }

                if (this.socket !== socket) {
                    return;
                }

                this.socket = null;
                this.runtimeInfo.set(null);
                this.state.set(opened ? 'disconnected' : 'not_running');
                this.rejectAllPending('The desktop runtime connection was closed.');

                if (!this.manualDisconnect && this.hasConnectedOnce && this.wanted) {
                    this.scheduleReconnect();
                }
            };
        });
    }

    private resolvePendingRequest(
        requestId: string,
        response: Extract<ServerMessage, { type: 'response' }>,
        body: Uint8Array<ArrayBuffer> | null = null,
    ): void {
        const pending = this.pendingRequests.get(requestId);
        if (!pending) {
            return;
        }

        clearTimeout(pending.timeoutHandle);
        this.pendingRequests.delete(requestId);

        if (response.ok) {
            pending.resolve({ payload: response.payload, body });
            return;
        }

        pending.reject(new Error(response.error?.message ?? 'The runtime rejected the request.'));
    }

    private rejectAllPending(message: string): void {
        for (const pending of this.pendingRequests.values()) {
            clearTimeout(pending.timeoutHandle);
            pending.reject(new Error(message));
        }
        this.pendingRequests.clear();
    }

    private scheduleReconnect(): void {
        if (this.reconnectTimer || this.manualDisconnect || !this.wanted) {
            return;
        }

        const delayIndex = Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1);
        const delay = RECONNECT_DELAYS_MS[delayIndex];
        this.reconnectAttempt += 1;
        this.state.set('reconnecting');

        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            if (this.manualDisconnect || !this.wanted || this.socket) {
                return;
            }

            void this.openSocket(true).catch((error: unknown) => {
                this.lastError.set(
                    error instanceof Error ? error.message : 'Could not reconnect to the desktop runtime.',
                );
                // The socket close handler schedules the next retry when possible.
                if (!this.socket && this.hasConnectedOnce) {
                    this.scheduleReconnect();
                }
            });
        }, delay);
    }

    /** Starts the runtime through the spixord:// handler, then connects once it is up. */
    async launchAndConnect(): Promise<void> {
        window.location.assign(RUNTIME_LAUNCH_URL);
        const deadline = Date.now() + LAUNCH_WAIT_MS;
        while (Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, LAUNCH_POLL_MS));
            try {
                await this.connect();
                return;
            } catch {
                // still starting, or the user is still signing in
            }
        }
        throw new Error('The runtime did not start. Make sure Spixord Runtime is installed.');
    }

    private async sendHello(socket: WebSocket): Promise<void> {
        const hello: ClientHelloMessage = {
            type: 'hello',
            protocol_version: DESKTOP_PROTOCOL_VERSION,
            pairing_token: await this.fetchLinkCode(),
            client_instance_id: this.clientInstanceId,
        };
        socket.send(JSON.stringify(hello));
    }

    private async fetchLinkCode(): Promise<string> {
        const response = await fetch(LINK_URL, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: '{}',
        });
        if (response.status === 401) {
            throw new Error('You are signed out. Sign in again to use the desktop runtime.');
        }
        if (!response.ok) {
            throw new Error(`Could not authorize the desktop runtime (${response.status}).`);
        }
        return ((await response.json()) as { code: string }).code;
    }

    async sendSceneToMax(): Promise<{ node_count: number }> {
        const frame = await this.sceneApiService.exportSceneForHost();
        const buffer = frame.buffer.slice(frame.byteOffset, frame.byteOffset + frame.byteLength) as ArrayBuffer;
        const { header, body } = decodeFrame(buffer);
        const result = await this.requestBinary<{ node_count: number }>(
            'peer.call',
            { peer: 'max', command: 'scene.import', payload: header },
            body,
            300_000,
        );
        return result.payload;
    }

    private clearReconnectTimer(): void {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }
}
