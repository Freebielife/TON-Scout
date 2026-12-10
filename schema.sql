CREATE TABLE IF NOT EXISTS wallets (chat_id INTEGER NOT NULL, wallet TEXT NOT NULL, PRIMARY KEY(chat_id,wallet));
CREATE TABLE IF NOT EXISTS reports (chat_id INTEGER PRIMARY KEY, report TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS scan_gate (chat_id INTEGER PRIMARY KEY, ts INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS scan_jobs (chat_id INTEGER PRIMARY KEY, job_id TEXT NOT NULL, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS source_cache (name TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS raffles_index (owner TEXT NOT NULL, token TEXT NOT NULL, generation INTEGER NOT NULL, PRIMARY KEY(owner,token,generation));
CREATE TABLE IF NOT EXISTS raffles_index_meta (id INTEGER PRIMARY KEY, generation INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS market_index (owner TEXT NOT NULL, nft TEXT NOT NULL, generation INTEGER NOT NULL, PRIMARY KEY(owner,nft,generation));
CREATE TABLE IF NOT EXISTS market_index_meta (id INTEGER PRIMARY KEY, generation INTEGER NOT NULL, complete INTEGER NOT NULL);


CREATE TABLE IF NOT EXISTS chat_preferences (chat_id INTEGER PRIMARY KEY, language TEXT NOT NULL DEFAULT 'ru', session TEXT);

-- Only navigation screens are replaced; completed reports are retained.
CREATE TABLE IF NOT EXISTS navigation (chat_id INTEGER PRIMARY KEY, message_id INTEGER NOT NULL, kind TEXT NOT NULL);
