export type InfiniteDragStart = {
    pointerId: number;
    button: number;
    pointerType: string;

    clientX: number;
    clientY: number;

    shiftKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    metaKey: boolean;
}

export type InfiniteDragMove = {
    deltaX: number;
    deltaY: number;

    shiftKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    metaKey: boolean;
}

export type InfiniteDragEndReason =
    | 'pointerup'
    | 'pointercancel'
    | 'pointerlock-exit'
    | 'blur'
    | 'visibilitychange'
    | 'destroy';
