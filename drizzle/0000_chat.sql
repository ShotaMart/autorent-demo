CREATE TABLE chat_conversations (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, name TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_admin_read INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE chat_messages (id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL REFERENCES chat_conversations(id), sender TEXT NOT NULL CHECK(sender IN ('user','admin')), body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2000), created_at INTEGER NOT NULL, client_id TEXT NOT NULL UNIQUE);
--> statement-breakpoint
CREATE INDEX chat_message_conversation ON chat_messages(conversation_id,id);
--> statement-breakpoint
CREATE TABLE chat_presence (id TEXT PRIMARY KEY, last_seen INTEGER NOT NULL);
