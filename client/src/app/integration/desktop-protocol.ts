/** Keep these wire names in sync with crates/integration-protocol/src/lib.rs. */

export const DESKTOP_PROTOCOL_VERSION = 1 as const;

export type DesktopConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export type ClientHelloMessage = {
    type: 'hello';
    protocol_version: typeof DESKTOP_PROTOCOL_VERSION;
    pairing_token: string;
    client_instance_id: string;
};

export type ClientRequestMessage = {
    type: 'request';
    request_id: string;
    command: string;
    payload: unknown;
};

export type ServerHelloAckMessage = {
    type: 'hello_ack';
    protocol_version: number;
    runtime_version: string;
    runtime_instance_id: string;
    session_id: string;
    capabilities: string[];
};

export type ServerEventMessage = {
    type: 'event';
    name: string;
    payload: unknown;
};

export type ServerResponseMessage = {
    type: 'response';
    request_id: string;
    ok: boolean;
    payload?: unknown;
    error?: {
        code: string;
        message: string;
    } | null;
};

export type ServerMessage = ServerHelloAckMessage | ServerEventMessage | ServerResponseMessage;

export type DesktopRuntimeInfo = {
    runtimeVersion: string;
    runtimeInstanceId: string;
    sessionId: string;
    capabilities: string[];
};

export type DesktopRuntimeEvent = {
    name: string;
    payload: unknown;
};
