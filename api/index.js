export default async function handler(req, res) {
  // Разрешаем запросы с вашего сайта uCoz (CORS)
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { search } = req.query;
  if (!search) {
    return res.status(400).json({ error: 'Не указан параметр search' });
  }

  const mirrors = [
    'https://jacred.xyz',
    'https://jac-red.ru',
    'https://maxvol.pro'
  ];

  for (const host of mirrors) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000); // таймаут 5 сек на зеркало

      const response = await fetch(
        `${host}/api/v1.0/torrents?search=${encodeURIComponent(search)}`,
        {
          signal: controller.signal,
          headers: { 'User-Agent': 'Mozilla/5.0' }
        }
      );
      clearTimeout(timeout);

      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data)) {
          return res.status(200).json(data);
        }
      }
    } catch (e) {
      // Переходим к следующему зеркалу
    }
  }

  return res.status(502).json({ error: 'Все серверы JacRed недоступны' });
}
