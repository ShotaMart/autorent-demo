ALTER TABLE chat_conversations ADD COLUMN auth_user_id TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX chat_conversation_auth_user ON chat_conversations(auth_user_id) WHERE auth_user_id IS NOT NULL;
