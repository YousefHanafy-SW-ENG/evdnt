CREATE TABLE `login_tries` (
	`visitor` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`until` integer NOT NULL
);
