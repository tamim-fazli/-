CREATE TABLE users (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username        VARCHAR(50)  NOT NULL UNIQUE,
  password_hash   VARCHAR(255) NOT NULL,
  full_name       VARCHAR(100) NOT NULL,
  location_name   VARCHAR(150) NOT NULL,
  role            TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
  failed_logins   INTEGER NOT NULL DEFAULT 0,
  locked_until    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE classification_codes (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        VARCHAR(20)  NOT NULL,
  description VARCHAR(255) NOT NULL,
  category    TEXT NOT NULL CHECK (category IN ('ثابت','غیرثابت'))
);

CREATE TABLE revenue_reports (
  id              INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_id         INTEGER NOT NULL REFERENCES classification_codes(id) ON DELETE CASCADE,
  fiscal_year     INTEGER NOT NULL,
  forecast_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
  q1_amount       NUMERIC(18,2) NOT NULL DEFAULT 0,
  q2_amount       NUMERIC(18,2) NOT NULL DEFAULT 0,
  q3_amount       NUMERIC(18,2) NOT NULL DEFAULT 0,
  q4_amount       NUMERIC(18,2) NOT NULL DEFAULT 0,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_id, fiscal_year)
);
