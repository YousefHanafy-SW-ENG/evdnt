ALTER TABLE `reports` ADD `headline` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `reports` ADD `highlights` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `reports` ADD `learned` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `reports` ADD `next` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `reports` ADD `source_hash` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `reports` ADD `settled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `reports` DROP COLUMN `body_md`;