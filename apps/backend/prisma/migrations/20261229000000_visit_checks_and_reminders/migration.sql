-- Reminders one day and two hours before, the customer's "I'm coming", and the shop's answer to
-- "Did the customer come?". New nullable columns only; nothing existing is read or changed.
ALTER TABLE "bookings"
    ADD COLUMN "dayReminderSentAt" TIMESTAMP(3),
    ADD COLUMN "soonReminderSentAt" TIMESTAMP(3),
    ADD COLUMN "customerComingAt" TIMESTAMP(3),
    ADD COLUMN "visitCheckSentAt" TIMESTAMP(3),
    ADD COLUMN "visitAnsweredAt" TIMESTAMP(3),
    ADD COLUMN "visitCame" BOOLEAN;
