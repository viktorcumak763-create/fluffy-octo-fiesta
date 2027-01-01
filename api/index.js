export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const kpId = req.query.kp;
  const fallbackQuery = req.query.q;

  const KP_API_KEY = process.env.KP_API_KEY || "9663b9ba-9593-4297-be3f-6bdb24ddebb0";

  if (!kpId && !fallbackQuery) {
    return res.status(400).json({ status: "error", message: "No kp or q parameter" });
  }

  try {
    let nameRu = "";
    let nameOrig = "";
    let year = "";
    let searchTitle = fallbackQuery || "";

    if (kpId) {
      const kpUrl = new URL("https://kinopoiskapiunofficial.tech");
      kpUrl.pathname = "/api/v2.2/films/" + encodeURIComponent(kpId);

      const kpRes = await fetch(kpUrl.toString(), {
        headers: {
          "X-API-KEY": KP_API_KEY,
          "Content-Type": "application/json"
        },
        signal: AbortSignal.timeout(3000)
      });

      if (!kpRes.ok) {
        throw new Error("Ошибка API Кинопоиска: HTTP " + kpRes.status);
      }

      const film = await kpRes.json();
      nameRu = film.nameRu || "";
      nameOrig = film.nameOriginal || film.nameEn || "";
      year = film.year ? String(film.year) : "";
      searchTitle = nameRu || nameOrig || fallbackQuery || "";
    }

    let results = [];

    // 1. Параллельный опрос всех зеркал JacRed (берем первый быстрый ответ за 3.5 сек)
    const jacMirrors = ["jacred.xyz", "jac.red", "jr.maxvol.pro"];
    const jacQuery = nameRu || searchTitle;

    if (jacQuery) {
      const jacRequests = jacMirrors.map(async (host) => {
        const jacUrl = new URL("https://" + host);
        jacUrl.pathname = "/api/v1.0/torrents";
        jacUrl.searchParams.set("search", jacQuery);
        if (year) jacUrl.searchParams.set("year", year);

        const jacRes = await fetch(jacUrl.toString(), {
          headers: { "User-Agent": "Mozilla/5.0" },
          signal: AbortSignal.timeout(3500)
        });

        if (!jacRes.ok) throw new Error("HTTP " + jacRes.status);
        const jacData = await jacRes.json();
        if (!Array.isArray(jacData) || jacData.length === 0) {
          throw new Error("Empty array");
        }
        return jacData;
      });

      try {
        let jacData = await Promise.any(jacRequests);

        if (year) {
          const yNum = Number(year);
          const exactYear = jacData.filter(item => {
            if (item.relased && Math.abs(Number(item.relased) - yNum) <= 1) return true;
            if (item.title && (item.title.includes(year) || item.title.includes(String(yNum + 1)))) return true;
            return false;
          });
          if (exactYear.length > 0) {
            jacData = exactYear;
          }
        }

        results = jacData
          .sort((a, b) => (b.sid || 0) - (a.sid || 0))
          .slice(0, 12)
          .map(item => ({
            title: item.title,
            hash: item.hash || "",
            magnet: item.magnet || "",
            size: Number(item.size || 0),
            seeds: Number(item.sid || 0)
          }));
      } catch (_e) {}
    }

    // 2. Запасной поиск в Knaben (только уникальные запросы, таймаут 3 сек)
    if (results.length === 0) {
      const knabenQueries = [...new Set([
        nameRu && year ? `${nameRu} ${year}` : nameRu,
        nameOrig && year ? `${nameOrig} ${year}` : nameOrig,
        searchTitle
      ].filter(Boolean))];

      const knabenUrl = new URL("https://knaben.org");
      knabenUrl.pathname = "/v1";

      for (const q of knabenQueries) {
        try {
          const apiRes = await fetch(knabenUrl.toString(), {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "User-Agent": "Mozilla/5.0"
            },
            body: JSON.stringify({
              query: q,
              size: 12,
              order_by: "seeders",
              order_direction: "desc"
            }),
            signal: AbortSignal.timeout(3000)
          });

          if (apiRes.ok) {
            const data = await apiRes.json();
            if (data.hits && data.hits.length > 0) {
              results = data.hits.map(item => ({
                title: item.title,
                hash: item.hash || "",
                magnet: item.magnetUrl || "",
                size: Number(item.bytes || 0),
                seeds: Number(item.seeders || 0)
              }));
              break;
            }
          }
        } catch (_e) {}
      }
    }

    if (results.length === 0) {
      return res.status(200).json({ status: "empty", movie: searchTitle, results: [] });
    }

    // Кэшируем ответ на CDN Vercel на 24 часа (86400 секунд)
    res.setHeader("Cache-Control", "s-maxage=86400, stale-while-revalidate");
    return res.status(200).json({ status: "ok", movie: searchTitle, results });

  } catch (err) {
    return res.status(502).json({ status: "error", message: String(err) });
  }
}
