CREATE TYPE "public"."alert_kind" AS ENUM('low_feedback_rating');--> statement-breakpoint
CREATE TYPE "public"."alert_severity" AS ENUM('info', 'warning', 'critical');--> statement-breakpoint
CREATE TYPE "public"."feedback_channel" AS ENUM('sms', 'qr');--> statement-breakpoint
CREATE TYPE "public"."feedback_request_status" AS ENUM('scheduled', 'sending', 'sent', 'skipped');--> statement-breakpoint
CREATE TYPE "public"."feedback_skip_reason" AS ENUM('no_consent', 'opted_out');--> statement-breakpoint
CREATE TYPE "public"."repair_order_source" AS ENUM('tekmetric', 'shopware', 'manual');--> statement-breakpoint
CREATE TYPE "public"."review_source" AS ENUM('google');--> statement-breakpoint
CREATE TYPE "public"."sms_consent_source" AS ENUM('verbal', 'written', 'web_form', 'import');--> statement-breakpoint
CREATE TYPE "public"."theme_tag" AS ENUM('pricing_clarity', 'communication', 'wait_time', 'workmanship');--> statement-breakpoint
CREATE TABLE "alert" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL,
	"kind" "alert_kind" NOT NULL,
	"ref" text NOT NULL,
	"severity" "alert_severity" NOT NULL,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alert_shop_kind_ref_unique" UNIQUE("shop_id","kind","ref"),
	CONSTRAINT "alert_ref_trimmed" CHECK (char_length(btrim("alert"."ref")) = char_length("alert"."ref") AND char_length("alert"."ref") BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE TABLE "customer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone_e164" text NOT NULL,
	"sms_consent_at" timestamp with time zone,
	"sms_consent_source" "sms_consent_source",
	"opted_out_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_shop_phone_unique" UNIQUE("shop_id","phone_e164"),
	CONSTRAINT "customer_id_shop_unique" UNIQUE("id","shop_id"),
	CONSTRAINT "customer_name_trimmed" CHECK (char_length(btrim("customer"."name")) = char_length("customer"."name") AND char_length("customer"."name") BETWEEN 1 AND 120),
	CONSTRAINT "customer_phone_e164" CHECK ("customer"."phone_e164" ~ '^\+[1-9][0-9]{7,14}$'),
	CONSTRAINT "customer_sms_consent_pair" CHECK (("customer"."sms_consent_at" IS NULL AND "customer"."sms_consent_source" IS NULL) OR ("customer"."sms_consent_at" IS NOT NULL AND "customer"."sms_consent_source" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "feedback_request" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repair_order_id" uuid NOT NULL,
	"shop_id" uuid NOT NULL,
	"status" "feedback_request_status" NOT NULL,
	"channel" "feedback_channel" NOT NULL,
	"scheduled_send_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"message_sid" text,
	"skip_reason" "feedback_skip_reason",
	"token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feedback_request_repair_order_unique" UNIQUE("repair_order_id"),
	CONSTRAINT "feedback_request_token_unique" UNIQUE("token"),
	CONSTRAINT "feedback_request_id_shop_unique" UNIQUE("id","shop_id"),
	CONSTRAINT "feedback_request_token_format" CHECK ("feedback_request"."token" ~ '^[A-Za-z0-9_-]{43,128}$'),
	CONSTRAINT "feedback_request_status_shape" CHECK ((
        "feedback_request"."status" = 'scheduled'
        AND "feedback_request"."sent_at" IS NULL
        AND "feedback_request"."message_sid" IS NULL
        AND "feedback_request"."skip_reason" IS NULL
        AND "feedback_request"."claimed_at" IS NULL
      ) OR (
        "feedback_request"."status" = 'sending'
        AND "feedback_request"."claimed_at" IS NOT NULL
        AND "feedback_request"."sent_at" IS NULL
        AND "feedback_request"."message_sid" IS NULL
        AND "feedback_request"."skip_reason" IS NULL
      ) OR (
        "feedback_request"."status" = 'sent'
        AND "feedback_request"."claimed_at" IS NOT NULL
        AND "feedback_request"."sent_at" IS NOT NULL
        AND "feedback_request"."message_sid" IS NOT NULL
        AND char_length("feedback_request"."message_sid") > 0
        AND "feedback_request"."skip_reason" IS NULL
      ) OR (
        "feedback_request"."status" = 'skipped'
        AND "feedback_request"."skip_reason" IS NOT NULL
        AND "feedback_request"."sent_at" IS NULL
        AND "feedback_request"."message_sid" IS NULL
        AND "feedback_request"."claimed_at" IS NULL
      ))
);
--> statement-breakpoint
CREATE TABLE "feedback_response_theme" (
	"response_id" uuid NOT NULL,
	"theme" "theme_tag" NOT NULL,
	CONSTRAINT "feedback_response_theme_response_id_theme_pk" PRIMARY KEY("response_id","theme")
);
--> statement-breakpoint
CREATE TABLE "feedback_response" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"feedback_request_id" uuid,
	"shop_id" uuid NOT NULL,
	"rating" smallint NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feedback_response_one_per_request" UNIQUE("feedback_request_id"),
	CONSTRAINT "feedback_response_rating_range" CHECK ("feedback_response"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "feedback_response_comment_trimmed" CHECK ("feedback_response"."comment" IS NULL OR (char_length(btrim("feedback_response"."comment")) = char_length("feedback_response"."comment") AND char_length("feedback_response"."comment") BETWEEN 1 AND 2000))
);
--> statement-breakpoint
CREATE TABLE "repair_order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"source" "repair_order_source" NOT NULL,
	"service_description" text NOT NULL,
	"completed_at" timestamp with time zone,
	"picked_up_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "repair_order_external_unique" UNIQUE("shop_id","source","external_id"),
	CONSTRAINT "repair_order_id_shop_unique" UNIQUE("id","shop_id"),
	CONSTRAINT "repair_order_external_id_trimmed" CHECK (char_length(btrim("repair_order"."external_id")) = char_length("repair_order"."external_id") AND char_length("repair_order"."external_id") BETWEEN 1 AND 128),
	CONSTRAINT "repair_order_service_trimmed" CHECK (char_length(btrim("repair_order"."service_description")) = char_length("repair_order"."service_description") AND char_length("repair_order"."service_description") BETWEEN 1 AND 200),
	CONSTRAINT "repair_order_pickup_after_complete" CHECK ("repair_order"."picked_up_at" IS NULL OR "repair_order"."completed_at" IS NULL OR "repair_order"."picked_up_at" >= "repair_order"."completed_at")
);
--> statement-breakpoint
CREATE TABLE "review" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"shop_id" uuid NOT NULL,
	"source" "review_source" NOT NULL,
	"external_id" text NOT NULL,
	"rating" smallint,
	"text" text,
	"author" text,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "review_source_external_unique" UNIQUE("source","external_id"),
	CONSTRAINT "review_external_id_trimmed" CHECK (char_length(btrim("review"."external_id")) = char_length("review"."external_id") AND char_length("review"."external_id") BETWEEN 1 AND 128),
	CONSTRAINT "review_rating_range" CHECK ("review"."rating" IS NULL OR "review"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "review_text_length" CHECK ("review"."text" IS NULL OR char_length("review"."text") <= 10000),
	CONSTRAINT "review_author_trimmed" CHECK ("review"."author" IS NULL OR (char_length(btrim("review"."author")) = char_length("review"."author") AND char_length("review"."author") BETWEEN 1 AND 200))
);
--> statement-breakpoint
CREATE TABLE "shop" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"timezone" text NOT NULL,
	"quiet_hours_start" time NOT NULL,
	"quiet_hours_end" time NOT NULL,
	"google_review_url" text,
	"owner_contact" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_slug_unique" UNIQUE("slug"),
	CONSTRAINT "shop_name_trimmed" CHECK (char_length(btrim("shop"."name")) = char_length("shop"."name") AND char_length("shop"."name") BETWEEN 1 AND 120),
	CONSTRAINT "shop_slug_format" CHECK ("shop"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
	CONSTRAINT "shop_timezone_trimmed" CHECK (char_length(btrim("shop"."timezone")) = char_length("shop"."timezone") AND char_length("shop"."timezone") BETWEEN 1 AND 64),
	CONSTRAINT "shop_quiet_hours_window" CHECK ("shop"."quiet_hours_start" <> "shop"."quiet_hours_end"),
	CONSTRAINT "shop_google_review_url_https" CHECK ("shop"."google_review_url" IS NULL OR (char_length("shop"."google_review_url") <= 500 AND "shop"."google_review_url" ~ '^https://[^[:space:]]+$')),
	CONSTRAINT "shop_owner_contact_trimmed" CHECK (char_length(btrim("shop"."owner_contact")) = char_length("shop"."owner_contact") AND char_length("shop"."owner_contact") BETWEEN 3 AND 200)
);
--> statement-breakpoint
ALTER TABLE "alert" ADD CONSTRAINT "alert_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_request" ADD CONSTRAINT "feedback_request_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_request" ADD CONSTRAINT "feedback_request_repair_order_same_shop_fk" FOREIGN KEY ("repair_order_id","shop_id") REFERENCES "public"."repair_order"("id","shop_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_response_theme" ADD CONSTRAINT "feedback_response_theme_response_id_feedback_response_id_fk" FOREIGN KEY ("response_id") REFERENCES "public"."feedback_response"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_response" ADD CONSTRAINT "feedback_response_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback_response" ADD CONSTRAINT "feedback_response_request_same_shop_fk" FOREIGN KEY ("feedback_request_id","shop_id") REFERENCES "public"."feedback_request"("id","shop_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repair_order" ADD CONSTRAINT "repair_order_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repair_order" ADD CONSTRAINT "repair_order_customer_same_shop_fk" FOREIGN KEY ("customer_id","shop_id") REFERENCES "public"."customer"("id","shop_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review" ADD CONSTRAINT "review_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_phone_idx" ON "customer" USING btree ("phone_e164");--> statement-breakpoint
CREATE INDEX "feedback_request_due_idx" ON "feedback_request" USING btree ("status","scheduled_send_at");