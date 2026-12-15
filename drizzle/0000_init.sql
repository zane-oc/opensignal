CREATE TABLE `events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`latitude` real NOT NULL,
	`longitude` real NOT NULL,
	`location_precision` text DEFAULT 'unknown' NOT NULL,
	`country_code` text,
	`region_name` text,
	`city_name` text
);
--> statement-breakpoint
CREATE INDEX `events_latitude_idx` ON `events` (`latitude`);--> statement-breakpoint
CREATE INDEX `events_longitude_idx` ON `events` (`longitude`);