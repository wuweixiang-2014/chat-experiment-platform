type Level = 'debug' | 'info' | 'warn' | 'error';

const levelOrder: Record<Level, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

function currentLevel(): Level {
  const env = (process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug')).toLowerCase();
  return (['debug', 'info', 'warn', 'error'].includes(env) ? (env as Level) : 'info');
}

function shouldLog(level: Level): boolean {
  return levelOrder[level] >= levelOrder[currentLevel()];
}

const SENSITIVE_KEYS = new Set(['password', 'pass', 'token', 'authorization', 'api_key', 'apikey', 'key', 'secret', 'access_token', 'id_token']);

function safeReplacer(this: any, key: string, value: unknown) {
  if (SENSITIVE_KEYS.has(key.toLowerCase())) return '***';
  return value;
}

function fmt(level: Level, message: string, meta?: unknown): string {
  const ts = new Date().toISOString();
  if (meta === undefined) return `[${ts}] [${level.toUpperCase()}] ${message}`;
  let tail = '';
  try {
    tail = ' ' + JSON.stringify(meta, safeReplacer);
  } catch {
    tail = ' ' + String(meta);
  }
  return `[${ts}] [${level.toUpperCase()}] ${message}${tail}`;
}

function emit(level: Level, message: string, meta?: unknown) {
  if (!shouldLog(level)) return;
  const line = fmt(level, message, meta);
  switch (level) {
    case 'debug':
      // console.debug can be hidden in some envs; use log for reliability
      console.log(line);
      break;
    case 'info':
      console.info(line);
      break;
    case 'warn':
      console.warn(line);
      break;
    case 'error':
      console.error(line);
      break;
  }
}

const logger = {
  debug(message: string, meta?: unknown) { emit('debug', message, meta); },
  info(message: string, meta?: unknown) { emit('info', message, meta); },
  warn(message: string, meta?: unknown) { emit('warn', message, meta); },
  error(message: string, meta?: unknown) { emit('error', message, meta); },
};

export default logger;

