import { ProlificService } from './prolificService';

describe('ProlificService', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    // 重置 process.env 以确保测试隔离
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    // 恢复原始环境
    process.env = originalEnv;
  });

  describe('Constructor and Configuration', () => {
    it('should enable mock mode when PROLIFIC_MOCK_MODE is true', () => {
      process.env.PROLIFIC_MOCK_MODE = 'true';
      const service = new ProlificService();
      expect(service.isEnabled()).toBe(true);
    });

    it('should be enabled if API token is provided', () => {
      process.env.PROLIFIC_API_TOKEN = 'test-token';
      const service = new ProlificService();
      expect(service.isEnabled()).toBe(true);
    });

    it('should be disabled if no token and mock mode is off', () => {
      delete process.env.PROLIFIC_API_TOKEN;
      delete process.env.PROLIFIC_MOCK_MODE;
      const service = new ProlificService();
      expect(service.isEnabled()).toBe(false);
    });
  });

  describe('Validation Logic', () => {
    const service = new ProlificService();

    it('should validate correct study IDs', () => {
      expect(() => service.ensureValidStudyId('65f1a2b3c4d5e6f7g8h9i0j')).not.toThrow();
      expect(() => service.ensureValidStudyId('abc-123')).not.toThrow();
    });

    it('should throw an error for invalid study IDs', () => {
      expect(() => service.ensureValidStudyId('invalid_id_with_underscore')).toThrow(/alphanumeric characters and dashes/);
      expect(() => service.ensureValidStudyId('!@#$%^')).toThrow();
      expect(() => service.ensureValidStudyId('a'.repeat(65))).toThrow(); // Too long
    });

    it('should validate correct completion codes', () => {
      expect(() => service.ensureValidCompletionCode('C123XYZ')).not.toThrow();
      expect(() => service.ensureValidCompletionCode('TEST-CODE_1')).not.toThrow();
    });

    it('should throw an error for invalid completion codes', () => {
      expect(() => service.ensureValidCompletionCode('INVALID CODE')).toThrow(/alphanumeric\/underscore\/dash/);
      expect(() => service.ensureValidCompletionCode('!@#$')).toThrow();
    });
  });

  describe('URL Building', () => {
    it('should build a completion URL correctly when base ends with ?cc=', () => {
      process.env.PROLIFIC_COMPLETION_URL_BASE = 'https://app.prolific.com/submissions/complete?cc=';
      const service = new ProlificService();
      const url = service.buildCompletionUrl('MY_CODE');
      expect(url).toBe('https://app.prolific.com/submissions/complete?cc=MY_CODE');
    });

    it('should build a completion URL correctly when base has no query string', () => {
      process.env.PROLIFIC_COMPLETION_URL_BASE = 'https://app.prolific.com/submissions/complete';
      const service = new ProlificService();
      const url = service.buildCompletionUrl('MY_CODE');
      expect(url).toBe('https://app.prolific.com/submissions/complete?cc=MY_CODE');
    });
  });

  describe('API Calls in Mock Mode', () => {
    beforeEach(() => {
      process.env.PROLIFIC_MOCK_MODE = 'true';
    });

    it('createStudy should return a mock study object', async () => {
      const service = new ProlificService();
      const payload = { name: 'Test Study', total_available_places: 10 };
      const study = await service.createStudy(payload);

      expect(study).toBeDefined();
      expect(study.id).toMatch(/^MOCK-/);
      expect(study.completion_code).toBe('MOCK-CODE');
    });

    it('publishStudy should return a mock published study object', async () => {
      const service = new ProlificService();
      const draftId = 'MOCK-DRAFT123';
      const study = await service.publishStudy(draftId);

      expect(study).toBeDefined();
      expect(study.id).toBe('PUB-DRAFT123');
      expect(study.status).toBe('PUBLISHED');
    });
  });
});