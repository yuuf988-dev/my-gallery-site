const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

// データベースの作成・接続
const db = new sqlite3.Database('./nhentai_gallery.db');

// --- テーブル作成 & サンプルデータ自動生成 ---
db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS galleries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title_japanese TEXT NOT NULL,
      title_english TEXT,
      cover_url TEXT NOT NULL,
      pages_count INTEGER DEFAULT 0,
      views_count INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS gallery_tags (
      gallery_id INTEGER,
      tag_id INTEGER,
      PRIMARY KEY (gallery_id, tag_id)
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS gallery_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      gallery_id INTEGER,
      page_number INTEGER NOT NULL,
      image_url TEXT NOT NULL
    )
  `);

  // 初回起動時にテストデータを30件自動作成
  db.get("SELECT COUNT(*) AS count FROM galleries", (err, row) => {
    if (row && row.count === 0) {
      console.log("初期サンプルデータを生成中...");
      db.run("INSERT INTO tags (name, type) VALUES ('japanese', 'language'), ('english', 'language')");

      for (let i = 1; i <= 30; i++) {
        const title = `[サークル名] サンプル作品 Vol.${i} (オリジナル) [日本語]`;
        const cover = `https://placehold.co/300x420/1f1d24/ed2553?text=Cover+${i}`;
        const pages = Math.floor(Math.random() * 20) + 10;
        const views = Math.floor(Math.random() * 3000);

        db.run(
          "INSERT INTO galleries (title_japanese, cover_url, pages_count, views_count) VALUES (?, ?, ?, ?)",
          [title, cover, pages, views],
          function (err) {
            if (err) return;
            const galleryId = this.lastID;
            db.run("INSERT INTO gallery_tags (gallery_id, tag_id) VALUES (?, 1)", [galleryId]);

            for (let p = 1; p <= pages; p++) {
              db.run(
                "INSERT INTO gallery_pages (gallery_id, page_number, image_url) VALUES (?, ?, ?)",
                [galleryId, p, `https://placehold.co/800x1100/1f1d24/ffffff?text=Page+${p}`]
              );
            }
          }
        );
      }
    }
  });
});

// --- API エンドポイント ---

// 1. 作品一覧・検索 API
app.get('/api/galleries', (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = 18;
  const offset = (page - 1) * limit;
  const lang = req.query.language || 'japanese';
  const sort = req.query.sort || 'date';
  const search = req.query.q || '';

  let query = `
    SELECT DISTINCT g.id, g.title_japanese, g.title_english, g.cover_url, g.pages_count, g.views_count
    FROM galleries g
    LEFT JOIN gallery_tags gt ON g.id = gt.gallery_id
    LEFT JOIN tags t ON gt.tag_id = t.id
    WHERE 1=1
  `;
  const params = [];

  if (lang && lang !== 'all') {
    query += ` AND t.name = ? AND t.type = 'language'`;
    params.push(lang);
  }

  if (search) {
    query += ` AND (g.title_japanese LIKE ? OR g.title_english LIKE ?)`;
    params.push(`%${search}%`, `%${search}%`);
  }

  if (sort === 'popular') {
    query += ` ORDER BY g.views_count DESC, g.id DESC`;
  } else {
    query += ` ORDER BY g.id DESC`;
  }

  query += ` LIMIT ? OFFSET ?`;
  params.push(limit, offset);

  db.all(query, params, (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    db.get("SELECT COUNT(*) AS total FROM galleries", [], (err, countRow) => {
      res.json({
        page,
        limit,
        total: countRow ? countRow.total : 0,
        totalPages: countRow ? Math.ceil(countRow.total / limit) : 1,
        data: rows
      });
    });
  });
});

// 2. 単一作品詳細 API
app.get('/api/galleries/:id', (req, res) => {
  const galleryId = req.params.id;
  db.run("UPDATE galleries SET views_count = views_count + 1 WHERE id = ?", [galleryId]);

  db.get("SELECT * FROM galleries WHERE id = ?", [galleryId], (err, gallery) => {
    if (err || !gallery) return res.status(404).json({ error: "Gallery not found" });

    db.all("SELECT * FROM gallery_pages WHERE gallery_id = ? ORDER BY page_number ASC", [galleryId], (err, pages) => {
      res.json({ ...gallery, pages: pages || [] });
    });
  });
});

// 静的ファイルの配信設定
app.use(express.static(path.join(__dirname, 'public')));

// サーバー起動
const PORT = process.env.PORT || 3000;

app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on port ${PORT}`);
});
