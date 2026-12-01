CREATE TABLE `budget` (
	`id` integer PRIMARY KEY NOT NULL,
	`cap_usd` real DEFAULT 9 NOT NULL,
	`spent_usd` real DEFAULT 0 NOT NULL,
	CONSTRAINT "budget_single_row" CHECK("budget"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `installs` (
	`install_id` text NOT NULL,
	`day` text NOT NULL,
	`spent_usd` real DEFAULT 0 NOT NULL,
	PRIMARY KEY(`install_id`, `day`)
);
--> statement-breakpoint
CREATE TABLE `ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`ts` text NOT NULL,
	`install_id` text NOT NULL,
	`video_id` text NOT NULL,
	`route` text NOT NULL,
	`mode` text NOT NULL,
	`attempt` text NOT NULL,
	`ok` integer NOT NULL,
	`error` text,
	`input_tokens` integer NOT NULL,
	`cached_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`reasoning_tokens` integer NOT NULL,
	`cost_usd` real NOT NULL,
	`latency_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ledger_ts_idx` ON `ledger` (`ts`);--> statement-breakpoint
CREATE INDEX `ledger_video_idx` ON `ledger` (`video_id`);--> statement-breakpoint
CREATE TABLE `tracks` (
	`video_id` text NOT NULL,
	`pipeline_version` text NOT NULL,
	`mode` text NOT NULL,
	`status` text DEFAULT 'partial' NOT NULL,
	`cues_json` text DEFAULT '[]' NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`video_id`, `pipeline_version`, `mode`)
);
