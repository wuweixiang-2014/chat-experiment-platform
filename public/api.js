// public/api.js

const api = {
  async request(method, url, body = null) {
    const headers = {
      'Content-Type': 'application/json',
    };

    // 从 localStorage 读取令牌并添加到请求头
    const token = localStorage.getItem('access_token');
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const config = {
      method,
      headers,
    };

    if (body) {
      config.body = JSON.stringify(body);
    }

    const response = await fetch(url, config);
    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      // 从后端响应中提取更详细的错误信息
      const errorMessage = data.message || data.detail || `Request failed with status ${response.status}`;
      throw new Error(errorMessage);
    }

    return data;
  },

  get(url) {
    return this.request('GET', url);
  },

  post(url, body) {
    return this.request('POST', url, body);
  },
  // 您可以根据需要添加 put, delete 等方法
};
