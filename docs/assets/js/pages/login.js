// Sign-in page. Standalone (no imports) because it is served before the visitor is signed in.
(() => {
  'use strict';
  const form = document.getElementById('login-form');
  const error = document.getElementById('login-error');
  const button = form.querySelector('button');
  const next = new URLSearchParams(location.search).get('next') || '/';
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const githubLink = document.getElementById('github-link');
  githubLink.href = `/oauth/member/start.node.js?next=${encodeURIComponent(safeNext)}`;

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (!data.username.trim() || !data.password) {
      error.textContent = '请输入用户名和密码。';
      return;
    }
    error.textContent = '';
    button.disabled = true;
    button.firstChild.textContent = '正在登录 ';
    try {
      const response = await fetch('/auth/login.node.js', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, next: safeNext }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || '登录失败，请稍后重试。');
      location.replace(result.next || '/');
    } catch (err) {
      error.textContent = err.message === 'Failed to fetch' ? '网络连接失败，请检查网络后重试。' : err.message;
      form.password.select();
      button.disabled = false;
      button.firstChild.textContent = '登录 ';
    }
  });
})();
