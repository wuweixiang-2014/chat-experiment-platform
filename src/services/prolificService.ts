import { fetch } from 'undici';
import logger from '../utils/logger';

export type ProlificStudy = {
  id: string;
  completion_code?: string;
  completion_link?: string;
  [key: string]: any;
};

export type ProlificSubmission = {
  id: string;
  participant_id: string;
  study: string;
  status?: string;
  [key: string]: any;
};

export type ProlificCreateStudyInput = Record<string, any>;

const DEFAULT_BASE_URL = 'https://api.prolific.com/api/v1/';
const DEFAULT_COMPLETION_HOST = 'app.prolific.com';
const COMPLETION_CODE_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const STUDY_ID_REGEX = /^[A-Za-z0-9-]{3,64}$/;

function normaliseBaseUrl(input: string): string {
  const parsed = new URL(input);
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error(`Invalid PROLIFIC_API_BASE_URL protocol: ${parsed.protocol}`);
  }
  if (!parsed.pathname.endsWith('/')) {
    parsed.pathname = `${parsed.pathname}/`;
  }
  return parsed.toString();
}

function sanitiseCompletionBaseUrl(input: string): string {
  const parsed = new URL(input);
  if (!['https:', 'http:'].includes(parsed.protocol)) {
    throw new Error('Prolific completion base URL must use http/https scheme');
  }
  return parsed.toString();
}

export class ProlificService {
  private readonly token: string | undefined;
  private readonly baseUrl: string;
  private readonly completionUrlBase: string | undefined;
  private readonly allowedCompletionHosts: Set<string>;
  private readonly mockMode: boolean;

  constructor() {
    this.token = process.env.PROLIFIC_API_TOKEN || undefined;
    this.mockMode = String(process.env.PROLIFIC_MOCK_MODE || '').toLowerCase() === 'true';
    const rawBase = process.env.PROLIFIC_API_BASE_URL || DEFAULT_BASE_URL;
    this.baseUrl = normaliseBaseUrl(rawBase);

    const baseCompletion = process.env.PROLIFIC_COMPLETION_URL_BASE || process.env.PROLIFIC_COMPLETION_URL || undefined;
    this.allowedCompletionHosts = new Set(
      (process.env.PROLIFIC_ALLOWED_COMPLETION_HOSTS || '')
        .split(',')
        .map(h => h.trim().toLowerCase())
        .filter(Boolean)
    );

    if (baseCompletion) {
      this.completionUrlBase = sanitiseCompletionBaseUrl(baseCompletion);
      try {
        const host = new URL(this.completionUrlBase).host.toLowerCase();
        this.allowedCompletionHosts.add(host);
      } catch (err) {
        throw new Error('Invalid PROLIFIC_COMPLETION_URL_BASE value');
      }
    } else {
      this.completionUrlBase = undefined;
    }

    if (!this.allowedCompletionHosts.size) {
      this.allowedCompletionHosts.add(DEFAULT_COMPLETION_HOST);
    }
  }

  public isEnabled(): boolean {
    return this.mockMode || !!this.token;
  }

  public isAllowedCompletionUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:' && this.allowedCompletionHosts.has(parsed.host.toLowerCase());
    } catch {
      return false;
    }
  }

  public ensureValidStudyId(studyId?: string | null): string | undefined {
    if (!studyId) return undefined;
    if (!STUDY_ID_REGEX.test(studyId)) {
      throw new Error('prolific_study_id must contain only alphanumeric characters and dashes (3-64 chars)');
    }
    return studyId;
  }

  public ensureValidCompletionCode(code?: string | null): string | undefined {
    if (!code) return undefined;
    if (!COMPLETION_CODE_REGEX.test(code)) {
      throw new Error('prolific_completion_code must be alphanumeric/underscore/dash (max 64 characters)');
    }
    return code;
  }

  public normaliseCompletionUrl(url: string): string {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      throw new Error('Prolific completion URL must use https scheme');
    }
    if (!this.allowedCompletionHosts.has(parsed.host.toLowerCase())) {
      throw new Error(`Prolific completion URL host not allowed: ${parsed.host}`);
    }
    return parsed.toString();
  }

  public buildCompletionUrl(code?: string | null): string | undefined {
    if (!code) return undefined;
    const base = this.completionUrlBase;
    if (!base) return undefined;
    const parsedBase = new URL(base);
    let completionUrl: string;
    if (base.includes('{CODE}')) {
      completionUrl = base.replace('{CODE}', encodeURIComponent(code));
    } else if (parsedBase.searchParams.has('cc')) {
      parsedBase.searchParams.set('cc', code);
      completionUrl = parsedBase.toString();
    } else if (base.endsWith('=')) {
      completionUrl = `${base}${encodeURIComponent(code)}`;
    } else {
      const separator = base.includes('?') ? (base.endsWith('&') || base.endsWith('?') ? '' : '&') : '?';
      completionUrl = `${base}${separator}cc=${encodeURIComponent(code)}`;
    }
    return this.normaliseCompletionUrl(completionUrl);
  }

  public async createStudy(payload: ProlificCreateStudyInput): Promise<ProlificStudy> {
    this.ensureEnabled();
    if (this.mockMode) {
      const id = `MOCK-${Math.random().toString(36).slice(2, 10)}`;
      const completion_code = payload?.completion_code || 'MOCK-CODE';
      return { id, completion_code } as ProlificStudy;
    }
    return this.request<ProlificStudy>('POST', 'studies/', payload);
  }

  public async getStudy(studyId: string): Promise<ProlificStudy> {
    this.ensureEnabled();
    if (this.mockMode) {
      return { id: studyId, completion_code: 'MOCK-CODE' } as ProlificStudy;
    }
    return this.request<ProlificStudy>('GET', `studies/${encodeURIComponent(studyId)}/`);
  }

  public async listStudies(): Promise<{ results: ProlificStudy[] }> {
    this.ensureEnabled();
    if (this.mockMode) {
      return {
        results: [
          { id: 'MOCK-STUDY-1', name: 'Mock Study 1', status: 'UNPUBLISHED' },
          { id: 'MOCK-STUDY-2', name: 'Mock Study 2', status: 'ACTIVE' },
        ],
      };
    }
    return this.request<{ results: ProlificStudy[] }>('GET', 'studies/');
  }

  public async publishStudy(draftId: string): Promise<ProlificStudy> {
    this.ensureEnabled();
    if (this.mockMode) {
      // In mock mode, publishing returns a new ID, simulating Prolific's behavior.
      const newId = `PUB-${draftId.replace('MOCK-', '')}`;
      return { id: newId, name: 'Published Mock Study', status: 'PUBLISHED' } as ProlificStudy;
    }
    return this.request<ProlificStudy>('POST', `studies/${encodeURIComponent(draftId)}/publish`);
  }

  public async getSubmission(submissionId: string): Promise<ProlificSubmission> {
    this.ensureEnabled();
    if (this.mockMode) {
      return { id: submissionId, participant_id: 'MOCK-PID', study: 'MOCK-STUDY', status: 'AWAITING_REVIEW' };
    }
    return this.request<ProlificSubmission>('GET', `submissions/${encodeURIComponent(submissionId)}/`);
  }

  public async approveSubmission(submissionId: string): Promise<void> {
    this.ensureEnabled();
    if (this.mockMode) return;
    await this.request('POST', `submissions/${encodeURIComponent(submissionId)}/approve`);
  }

  public async returnSubmission(submissionId: string, feedback: string): Promise<void> {
    this.ensureEnabled();
    if (this.mockMode) return;
    await this.request('POST', `submissions/${encodeURIComponent(submissionId)}/reject`, {
      reason: feedback,
    });
  }

  private ensureEnabled(): void {
    if (!this.token && !this.mockMode) {
      throw new Error('Prolific API token not configured. Set PROLIFIC_API_TOKEN to enable this feature.');
    }
  }

  private async request<T = any>(method: string, path: string, body?: Record<string, any>): Promise<T> {
    const token = this.token;
    if (!token) {
      throw new Error('Prolific API token not configured');
    }
    const normalizedPath = path.startsWith('/') ? path.slice(1) : path;
    const url = new URL(normalizedPath, this.baseUrl).toString();
    const authScheme = (process.env.PROLIFIC_AUTH_SCHEME || 'Token').trim();
    const headers: Record<string, string> = {
      Authorization: `${authScheme} ${token}`,
      Accept: 'application/json',
    };
    let payload: string | undefined;
    if (body) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
    }

    logger.debug(`Prolific API Request: ${method} ${url}`);
    logger.debug('Prolific API Request Headers', headers);
    if (payload) {
      logger.debug(`Prolific API Request Body: ${payload}`);
    }

    const response = await fetch(url, {
      method,
      headers,
      body: payload,
    });
    try {
      const headerLog: Record<string, string> = {};
      response.headers.forEach((v, k) => { headerLog[k] = v; });
      logger.debug('Prolific API Response Headers', headerLog);
    } catch {}
    const text = await response.text();
    const isJson = (response.headers.get('content-type') || '').includes('application/json');
    const data = text ? (isJson ? JSON.parse(text) : text) : undefined;

    if (!response.ok) {
      const detail = typeof data === 'string' ? data : JSON.stringify(data);
      const statusLine = `${response.status} ${response.statusText}`.trim();
      const message = detail ? `${statusLine} ${detail}`.trim() : statusLine;
      logger.error(`Prolific API Response Error: ${method} ${url} failed: ${message}`);
      throw new Error(`Prolific API ${method} ${url} failed: ${message}`);
    }

    logger.debug(`Prolific API Response: ${method} ${url} -> ${response.status} ${response.statusText}`);
    if (text) {
      logger.debug(`Prolific API Response Body: ${text}`);
    }

    return data as T;
  }
}

export default ProlificService;
