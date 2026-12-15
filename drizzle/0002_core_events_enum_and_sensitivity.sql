PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_event_evidence` (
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
	CONSTRAINT "event_evidence_type_check" CHECK("__new_event_evidence"."evidence_type" in ('photo','video','audio','document','link','screenshot','testimony','other')),
	CONSTRAINT "event_evidence_source_kind_check" CHECK("__new_event_evidence"."source_kind" is null or "__new_event_evidence"."source_kind" in ('witness','hearsay','remote_observation','secondhand','official')),
	CONSTRAINT "event_evidence_verification_check" CHECK("__new_event_evidence"."verification_status" in ('unverified','pending','partially_verified','verified','disputed','debunked')),
	CONSTRAINT "event_evidence_captured_latitude_check" CHECK("__new_event_evidence"."captured_latitude" is null or "__new_event_evidence"."captured_latitude" between -90 and 90),
	CONSTRAINT "event_evidence_captured_longitude_check" CHECK("__new_event_evidence"."captured_longitude" is null or "__new_event_evidence"."captured_longitude" between -180 and 180),
	CONSTRAINT "event_evidence_size_check" CHECK("__new_event_evidence"."byte_size" is null or "__new_event_evidence"."byte_size" between 0 and 20971520)
);
--> statement-breakpoint
INSERT INTO `__new_event_evidence`("id", "event_id", "submitted_by", "evidence_type", "source_kind", "title", "description", "source_url", "storage_key", "mime_type", "byte_size", "checksum_sha256", "width", "height", "duration_ms", "captured_at", "captured_latitude", "captured_longitude", "verification_status", "verified_by", "verified_at", "verification_note", "created_at", "updated_at", "deleted_at") SELECT "id", "event_id", "submitted_by", "evidence_type", "source_kind", "title", "description", "source_url", "storage_key", "mime_type", "byte_size", "checksum_sha256", "width", "height", "duration_ms", "captured_at", "captured_latitude", "captured_longitude", CASE WHEN "verification_status" = 'rejected' THEN 'disputed' ELSE "verification_status" END, "verified_by", "verified_at", "verification_note", "created_at", "updated_at", "deleted_at" FROM `event_evidence`;--> statement-breakpoint
DROP TABLE `event_evidence`;--> statement-breakpoint
ALTER TABLE `__new_event_evidence` RENAME TO `event_evidence`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `event_evidence_event_idx` ON `event_evidence` (`event_id`,`verification_status`);--> statement-breakpoint
CREATE INDEX `event_evidence_submitter_idx` ON `event_evidence` (`submitted_by`);--> statement-breakpoint
CREATE TABLE `__new_event_updates` (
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
	CONSTRAINT "event_updates_type_check" CHECK("__new_event_updates"."update_type" in ('created','correction','new_info','status_change','evidence_added','clarification','retraction','verification_result','moderation_action')),
	CONSTRAINT "event_updates_body_length_check" CHECK(length("__new_event_updates"."body") between 1 and 5000)
);
--> statement-breakpoint
INSERT INTO `__new_event_updates`("id", "event_id", "author_id", "update_type", "title", "body", "prev_status", "new_status", "prev_evidence_status", "new_evidence_status", "is_pinned", "created_at", "updated_at", "deleted_at") SELECT "id", "event_id", "author_id", "update_type", "title", "body", "prev_status", "new_status", "prev_evidence_status", "new_evidence_status", "is_pinned", "created_at", "updated_at", "deleted_at" FROM `event_updates`;--> statement-breakpoint
DROP TABLE `event_updates`;--> statement-breakpoint
ALTER TABLE `__new_event_updates` RENAME TO `event_updates`;--> statement-breakpoint
CREATE INDEX `event_updates_event_idx` ON `event_updates` (`event_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `event_updates_pinned_idx` ON `event_updates` (`event_id`,`is_pinned`);--> statement-breakpoint
CREATE TABLE `__new_moderation_actions` (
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
	CONSTRAINT "moderation_actions_target_type_check" CHECK("__new_moderation_actions"."target_type" in ('event','comment','evidence','update','user','report','category')),
	CONSTRAINT "moderation_actions_action_check" CHECK("__new_moderation_actions"."action" in ('approve','hide','restore','lock','unlock','delete','warn','suspend','ban','verify_evidence','reject_evidence','dismiss_report','resolve_report','set_event_status','set_evidence_status','role_change','unban','note','category_update'))
);
--> statement-breakpoint
INSERT INTO `__new_moderation_actions`("id", "moderator_id", "target_type", "target_id", "action", "reason", "internal_note", "report_id", "created_at") SELECT "id", "moderator_id", "target_type", "target_id", "action", "reason", "internal_note", "report_id", "created_at" FROM `moderation_actions`;--> statement-breakpoint
DROP TABLE `moderation_actions`;--> statement-breakpoint
ALTER TABLE `__new_moderation_actions` RENAME TO `moderation_actions`;--> statement-breakpoint
CREATE INDEX `moderation_actions_target_idx` ON `moderation_actions` (`target_type`,`target_id`);--> statement-breakpoint
CREATE INDEX `moderation_actions_moderator_idx` ON `moderation_actions` (`moderator_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `__new_notifications` (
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
	CONSTRAINT "notifications_type_check" CHECK("__new_notifications"."type" in ('comment','comment_reply','mention','event_vote','evidence_verified','event_status','event_update','report_resolved','moderation','system')),
	CONSTRAINT "notifications_payload_check" CHECK("__new_notifications"."payload" is null or json_valid("__new_notifications"."payload"))
);
--> statement-breakpoint
INSERT INTO `__new_notifications`("id", "user_id", "type", "actor_id", "target_type", "target_id", "title", "body", "payload", "read_at", "created_at") SELECT "id", "user_id", "type", "actor_id", "target_type", "target_id", "title", "body", "payload", "read_at", "created_at" FROM `notifications`;--> statement-breakpoint
DROP TABLE `notifications`;--> statement-breakpoint
ALTER TABLE `__new_notifications` RENAME TO `notifications`;--> statement-breakpoint
CREATE INDEX `notifications_user_read_idx` ON `notifications` (`user_id`,`read_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_user_created_idx` ON `notifications` (`user_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `events` ADD `is_sensitive` integer DEFAULT false NOT NULL;
