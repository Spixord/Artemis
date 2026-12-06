export const DESKTOP_PROTOCOL_VERSION = 1 as const;

export type DesktopConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'not_running';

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

export function encodeFrame(header: object, body: Uint8Array): ArrayBuffer {
    const headerBytes = new TextEncoder().encode(JSON.stringify(header));
    const out = new Uint8Array(4 + headerBytes.byteLength + body.byteLength);

    new DataView(out.buffer).setUint32(0, headerBytes.byteLength, true);
    out.set(headerBytes, 4);
    out.set(body, 4 + headerBytes.byteLength);

    return out.buffer;
}

export function decodeFrame(buffer: ArrayBuffer): { header: unknown; body: Uint8Array<ArrayBuffer> } {
    const headerLength = new DataView(buffer).getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength)));

    return { header, body: new Uint8Array(buffer, 4 + headerLength) };
}
