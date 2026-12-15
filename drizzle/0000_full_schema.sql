CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text,
	`actor_role` text,
	`action` text NOT NULL,
	`target_type` text,
	`target_id` text,
	`before_json` text,
	`after_json` text,
	`ip_hash` text,
	`user_agent_hash` text,
	`request_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "audit_logs_action_check" CHECK(length("audit_logs"."action") > 0),
	CONSTRAINT "audit_logs_before_json_check" CHECK("audit_logs"."before_json" is null or json_valid("audit_logs"."before_json")),
	CONSTRAINT "audit_logs_after_json_check" CHECK("audit_logs"."after_json" is null or json_valid("audit_logs"."after_json"))
);
--> statement-breakpoint
CREATE INDEX `audit_logs_created_idx` ON `audit_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_actor_idx` ON `audit_logs` (`actor_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `audit_logs_target_idx` ON `audit_logs` (`target_type`,`target_id`);--> statement-breakpoint
CREATE TABLE `event_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`name_zh` text NOT NULL,
	`name_en` text,
	`description` text,
	`icon` text,
	`color` text,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_categories_slug_unique` ON `event_categories` (`slug`);--> statement-breakpoint
CREATE INDEX `event_categories_active_sort_idx` ON `event_categories` (`is_active`,`sort_order`);--> statement-breakpoint
CREATE TABLE `event_comments` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`author_id` text,
	`parent_id` text,
	`depth` integer DEFAULT 0 NOT NULL,
	`body` text NOT NULL,
	`status` text DEFAULT 'visible' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`parent_id`) REFERENCES `event_comments`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "event_comments_body_length_check" CHECK(length("event_comments"."body") between 1 and 2000),
	CONSTRAINT "event_comments_status_check" CHECK("event_comments"."status" in ('visible','hidden','deleted')),
	CONSTRAINT "event_comments_depth_check" CHECK("event_comments"."depth" between 0 and 2)
);
--> statement-breakpoint
CREATE INDEX `event_comments_event_idx` ON `event_comments` (`event_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `event_comments_parent_idx` ON `event_comments` (`parent_id`);--> statement-breakpoint
CREATE INDEX `event_comments_author_idx` ON `event_comments` (`author_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `event_evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`submitted_by` text,
	`evidence_type` text NOT NULL,
	`source_kind` text,
	`title` text,
	`description` text,
	`source_url` text,
	`storage_key` text,
	`mime_type` text,
	`byte_size` integer,
	`checksum_sha256` text,
	`width` integer,
	`height` integer,
	`duration_ms` integer,
	`captured_at` integer,
	`captured_latitude` real,
	`captured_longitude` real,
	`verification_status` text DEFAULT 'unverified' NOT NULL,
	`verified_by` text,
	`verified_at` integer,
	`verification_note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`submitted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`verified_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "event_evidence_type_check" CHECK("event_evidence"."evidence_type" in ('photo','video','audio','document','link','screenshot','testimony','other')),
	CONSTRAINT "event_evidence_source_kind_check" CHECK("event_evidence"."source_kind" is null or "event_evidence"."source_kind" in ('witness','hearsay','remote_observation','secondhand','official')),
	CONSTRAINT "event_evidence_verification_check" CHECK("event_evidence"."verification_status" in ('unverified','pending','verified','rejected','disputed')),
	CONSTRAINT "event_evidence_captured_latitude_check" CHECK("event_evidence"."captured_latitude" is null or "event_evidence"."captured_latitude" between -90 and 90),
	CONSTRAINT "event_evidence_captured_longitude_check" CHECK("event_evidence"."captured_longitude" is null or "event_evidence"."captured_longitude" between -180 and 180),
	CONSTRAINT "event_evidence_size_check" CHECK("event_evidence"."byte_size" is null or "event_evidence"."byte_size" between 0 and 20971520)
);
--> statement-breakpoint
CREATE INDEX `event_evidence_event_idx` ON `event_evidence` (`event_id`,`verification_status`);--> statement-breakpoint
CREATE INDEX `event_evidence_submitter_idx` ON `event_evidence` (`submitted_by`);--> statement-breakpoint
CREATE TABLE `event_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`reporter_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`event_id` text,
	`reason` text NOT NULL,
	`details` text,
	`status` text DEFAULT 'open' NOT NULL,
	`handled_by` text,
	`handled_at` integer,
	`resolution_note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`reporter_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`handled_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "event_reports_target_type_check" CHECK("event_reports"."target_type" in ('event','comment','evidence','update','user')),
	CONSTRAINT "event_reports_reason_check" CHECK("event_reports"."reason" in ('misinformation','spam','harassment','privacy','illegal','other')),
	CONSTRAINT "event_reports_status_check" CHECK("event_reports"."status" in ('open','triaged','resolved','rejected')),
	CONSTRAINT "event_reports_target_id_check" CHECK(length("event_reports"."target_id") > 0),
	CONSTRAINT "event_reports_details_length_check" CHECK("event_reports"."details" is null or length("event_reports"."details") <= 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_reports_reporter_target_unique` ON `event_reports` (`reporter_id`,`target_type`,`target_id`);--> statement-breakpoint
CREATE INDEX `event_reports_status_idx` ON `event_reports` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `event_reports_target_idx` ON `event_reports` (`target_type`,`target_id`);--> statement-breakpoint
CREATE INDEX `event_reports_event_idx` ON `event_reports` (`event_id`);--> statement-breakpoint
CREATE TABLE `event_updates` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`author_id` text,
	`update_type` text NOT NULL,
	`title` text,
	`body` text NOT NULL,
	`prev_status` text,
	`new_status` text,
	`prev_evidence_status` text,
	`new_evidence_status` text,
	`is_pinned` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "event_updates_type_check" CHECK("event_updates"."update_type" in ('correction','new_info','status_change','evidence_added','clarification','retraction')),
	CONSTRAINT "event_updates_body_length_check" CHECK(length("event_updates"."body") between 1 and 5000)
);
--> statement-breakpoint
CREATE INDEX `event_updates_event_idx` ON `event_updates` (`event_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `event_updates_pinned_idx` ON `event_updates` (`event_id`,`is_pinned`);--> statement-breakpoint
CREATE TABLE `event_votes` (
	`id` text PRIMARY KEY NOT NULL,
	`event_id` text NOT NULL,
	`user_id` text NOT NULL,
	`stance` text NOT NULL,
	`reason` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "event_votes_stance_check" CHECK("event_votes"."stance" in ('support','oppose','unsure')),
	CONSTRAINT "event_votes_reason_length_check" CHECK("event_votes"."reason" is null or length("event_votes"."reason") <= 280)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_votes_event_user_unique` ON `event_votes` (`event_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `event_votes_event_stance_idx` ON `event_votes` (`event_id`,`stance`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`author_id` text,
	`category_id` text,
	`title` text NOT NULL,
	`summary` text,
	`body` text,
	`source_type` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`evidence_status` text DEFAULT 'unverified' NOT NULL,
	`latitude` real NOT NULL,
	`longitude` real NOT NULL,
	`location_precision` text DEFAULT 'unknown' NOT NULL,
	`country_code` text,
	`region_name` text,
	`city_name` text,
	`location_label` text,
	`occurred_at` integer,
	`occurred_at_precision` text,
	`published_at` integer,
	`expires_at` integer,
	`last_activity_at` integer,
	`comment_count` integer DEFAULT 0 NOT NULL,
	`evidence_count` integer DEFAULT 0 NOT NULL,
	`is_locked` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`category_id`) REFERENCES `event_categories`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "events_latitude_check" CHECK("events"."latitude" between -90 and 90),
	CONSTRAINT "events_longitude_check" CHECK("events"."longitude" between -180 and 180),
	CONSTRAINT "events_status_check" CHECK("events"."status" in ('draft','published','under_review','hidden','archived','expired')),
	CONSTRAINT "events_evidence_status_check" CHECK("events"."evidence_status" in ('unverified','pending','partially_verified','verified','disputed','debunked')),
	CONSTRAINT "events_source_type_check" CHECK("events"."source_type" in ('witness','hearsay','remote_observation','secondhand','official')),
	CONSTRAINT "events_location_precision_check" CHECK("events"."location_precision" in ('exact','district','city','region','country','unknown')),
	CONSTRAINT "events_occurred_precision_check" CHECK("events"."occurred_at_precision" is null or "events"."occurred_at_precision" in ('exact','hour','day','month','year')),
	CONSTRAINT "events_country_code_check" CHECK("events"."country_code" is null or length("events"."country_code") = 2),
	CONSTRAINT "events_title_length_check" CHECK(length("events"."title") between 1 and 200),
	CONSTRAINT "events_expires_within_one_year_check" CHECK("events"."expires_at" is null or "events"."published_at" is null or "events"."expires_at" <= "events"."published_at" + 31536000)
);
--> statement-breakpoint
CREATE INDEX `events_lat_lng_idx` ON `events` (`latitude`,`longitude`);--> statement-breakpoint
CREATE INDEX `events_status_published_idx` ON `events` (`status`,`published_at`);--> statement-breakpoint
CREATE INDEX `events_expires_idx` ON `events` (`expires_at`);--> statement-breakpoint
CREATE INDEX `events_author_idx` ON `events` (`author_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `events_category_status_idx` ON `events` (`category_id`,`status`);--> statement-breakpoint
CREATE INDEX `events_evidence_status_idx` ON `events` (`evidence_status`);--> statement-breakpoint
CREATE TABLE `moderation_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`moderator_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`action` text NOT NULL,
	`reason` text,
	`internal_note` text,
	`report_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`moderator_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`report_id`) REFERENCES `event_reports`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "moderation_actions_target_type_check" CHECK("moderation_actions"."target_type" in ('event','comment','evidence','update','user','report')),
	CONSTRAINT "moderation_actions_action_check" CHECK("moderation_actions"."action" in ('approve','hide','restore','lock','unlock','delete','warn','suspend','ban','verify_evidence','reject_evidence','dismiss_report'))
);
--> statement-breakpoint
CREATE INDEX `moderation_actions_target_idx` ON `moderation_actions` (`target_type`,`target_id`);--> statement-breakpoint
CREATE INDEX `moderation_actions_moderator_idx` ON `moderation_actions` (`moderator_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`actor_id` text,
	`target_type` text,
	`target_id` text,
	`title` text NOT NULL,
	`body` text,
	`payload` text,
	`read_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "notifications_type_check" CHECK("notifications"."type" in ('comment_reply','mention','event_vote','evidence_verified','event_status','report_resolved','moderation','system')),
	CONSTRAINT "notifications_payload_check" CHECK("notifications"."payload" is null or json_valid("notifications"."payload"))
);
--> statement-breakpoint
CREATE INDEX `notifications_user_read_idx` ON `notifications` (`user_id`,`read_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_user_created_idx` ON `notifications` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `passkey_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`credential_id` text NOT NULL,
	`public_key` blob NOT NULL,
	`counter` integer DEFAULT 0 NOT NULL,
	`transports` text,
	`device_type` text,
	`backed_up` integer DEFAULT false NOT NULL,
	`aaguid` text,
	`attestation_type` text,
	`nickname` text,
	`last_used_at` integer,
	`created_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "passkey_credentials_device_type_check" CHECK("passkey_credentials"."device_type" is null or "passkey_credentials"."device_type" in ('singleDevice','multiDevice')),
	CONSTRAINT "passkey_credentials_counter_check" CHECK("passkey_credentials"."counter" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `passkey_credentials_credential_id_unique` ON `passkey_credentials` (`credential_id`);--> statement-breakpoint
CREATE INDEX `passkey_credentials_user_idx` ON `passkey_credentials` (`user_id`);--> statement-breakpoint
CREATE TABLE `user_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`credential_id` text,
	`token_hash` text NOT NULL,
	`ip_hash` text,
	`user_agent` text,
	`created_at` integer NOT NULL,
	`last_active_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`credential_id`) REFERENCES `passkey_credentials`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "user_sessions_expiry_check" CHECK("user_sessions"."expires_at" > "user_sessions"."created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_sessions_token_hash_unique` ON `user_sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `user_sessions_user_idx` ON `user_sessions` (`user_id`,`revoked_at`);--> statement-breakpoint
CREATE INDEX `user_sessions_expires_idx` ON `user_sessions` (`expires_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`handle` text NOT NULL,
	`display_name` text NOT NULL,
	`email` text,
	`email_verified_at` integer,
	`role` text DEFAULT 'member' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`trust_level` integer DEFAULT 0 NOT NULL,
	`bio` text,
	`avatar_url` text,
	`locale` text DEFAULT 'zh-CN' NOT NULL,
	`timezone` text DEFAULT 'UTC' NOT NULL,
	`suspended_until` integer,
	`suspension_reason` text,
	`last_login_at` integer,
	`last_seen_at` integer,
	`anonymized_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	CONSTRAINT "users_handle_length_check" CHECK(length("users"."handle") between 3 and 32),
	CONSTRAINT "users_role_check" CHECK("users"."role" in ('member','moderator','admin')),
	CONSTRAINT "users_status_check" CHECK("users"."status" in ('active','suspended','deleted'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_handle_unique` ON `users` (`handle`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE INDEX `users_status_idx` ON `users` (`status`);--> statement-breakpoint
CREATE INDEX `users_role_idx` ON `users` (`role`);