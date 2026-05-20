import { Injectable } from '@angular/core';

export interface OperationSessionConfig {
  handle: number;
  opName: string;
  selection: any;
}

export interface PreviewRequest {
  seq: number;
  params: any;
}

@Injectable({
  providedIn: 'root',
})
export class OperationSessionService {
  private currentSeq = 0;
  private pendingSeqs = new Set<number>();
  private activeSession: OperationSessionConfig | null = null;

  /**
   * Start a new operation session
   */
  startSession(config: OperationSessionConfig): void {
    if (this.activeSession) {
      console.warn('Ending previous session before starting new one');
      this.endSession();
    }

    this.activeSession = config;
    this.currentSeq = 0;
    this.pendingSeqs.clear();
  }

  /**
   * Create a preview request with auto-incrementing sequence
   */
  createPreviewRequest(params: any): PreviewRequest {
    if (!this.activeSession) {
      throw new Error('No active session');
    }

    const seq = ++this.currentSeq;
    this.pendingSeqs.add(seq);

    return { seq, params };
  }

  /**
   * Mark a sequence as resolved
   */
  resolveSequence(seq: number): void {
    this.pendingSeqs.delete(seq);
  }

  /**
   * Check if a sequence is still pending
   */
  isSequencePending(seq: number): boolean {
    return this.pendingSeqs.has(seq);
  }

  /**
   * Get current sequence number
   */
  getCurrentSeq(): number {
    return this.currentSeq;
  }

  /**
   * Get active session config
   */
  getActiveSession(): OperationSessionConfig | null {
    return this.activeSession;
  }

  /**
   * Cancel all pending previews
   */
  cancelPending(): void {
    this.pendingSeqs.clear();
  }

  /**
   * End current session
   */
  endSession(): void {
    this.activeSession = null;
    this.currentSeq = 0;
    this.pendingSeqs.clear();
  }

  /**
   * Check if session is active
   */
  hasActiveSession(): boolean {
    return this.activeSession !== null;
  }
}
