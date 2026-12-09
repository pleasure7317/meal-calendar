-- 식단 데이터 테이블
CREATE TABLE meals (
  id SERIAL PRIMARY KEY,
  date_key TEXT NOT NULL UNIQUE,
  breakfast TEXT DEFAULT '',
  lunch TEXT DEFAULT '',
  dinner TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 기분 데이터 테이블
CREATE TABLE moods (
  id SERIAL PRIMARY KEY,
  date_key TEXT NOT NULL UNIQUE,
  mood TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- RLS 설정: publishable 키로 읽기/쓰기가 가능하도록 전체 허용 정책
-- (이미 테이블을 만든 상태라면 아래 부분만 실행해도 됩니다)
-- ============================================================

ALTER TABLE meals ENABLE ROW LEVEL SECURITY;
ALTER TABLE moods ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "public_all_meals" ON meals;
CREATE POLICY "public_all_meals" ON meals
  FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "public_all_moods" ON moods;
CREATE POLICY "public_all_moods" ON moods
  FOR ALL USING (true) WITH CHECK (true);

-- ============================================================
-- 우리의 추억 갤러리 (사진) 테이블 — 두 사람이 같이 보려면 필요
-- image 컬럼에 축소된 사진(base64)이 저장됩니다.
-- ============================================================
CREATE TABLE IF NOT EXISTS photos (
  id SERIAL PRIMARY KEY,
  image TEXT NOT NULL,
  photo_date TEXT,
  location TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 이미 photos 테이블이 있던 경우 컬럼만 추가
ALTER TABLE photos ADD COLUMN IF NOT EXISTS photo_date TEXT;
ALTER TABLE photos ADD COLUMN IF NOT EXISTS location TEXT;
-- 갤러리 목록용 썸네일(작은 이미지) — 로딩 속도 개선에 필요
ALTER TABLE photos ADD COLUMN IF NOT EXISTS thumb TEXT;
-- 사진 내용(메모)
ALTER TABLE photos ADD COLUMN IF NOT EXISTS memo TEXT;

ALTER TABLE photos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public_all_photos" ON photos;
CREATE POLICY "public_all_photos" ON photos
  FOR ALL USING (true) WITH CHECK (true);

-- 우리가 가본 곳 (네이버 지도 핀)
CREATE TABLE IF NOT EXISTS places (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  address TEXT,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  photo_ids JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE places ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public_all_places" ON places;
CREATE POLICY "public_all_places" ON places FOR ALL USING (true) WITH CHECK (true);

-- 너를 위한 시 (시·문구 모음)
CREATE TABLE IF NOT EXISTS poems (
  id SERIAL PRIMARY KEY,
  title TEXT,
  author TEXT,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE poems ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public_all_poems" ON poems;
CREATE POLICY "public_all_poems" ON poems FOR ALL USING (true) WITH CHECK (true);
ALTER TABLE poems ADD COLUMN IF NOT EXISTS post_date DATE;

-- 함께 본 영화 (포스터 모음)
CREATE TABLE IF NOT EXISTS movies (
  id SERIAL PRIMARY KEY,
  title TEXT,
  poster TEXT,
  thumb TEXT,
  watch_date DATE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE movies ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "public_all_movies" ON movies;
CREATE POLICY "public_all_movies" ON movies FOR ALL USING (true) WITH CHECK (true);
