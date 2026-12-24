import { expect, test } from "@playwright/test";
import { ADDONS, MockDb, ROOM_TYPES, loginAs, muscatDate } from "./helpers";

// Back-office journey as super_admin, then the reservation_desk restrictions.
// Desktop project only (matches playwright.config.ts).

test.describe("staff back-office", () => {
  let db: MockDb;

  test.beforeEach(async ({ request }) => {
    db = new MockDb(request);
    await db.cleanupInventory();
  });

  test.afterEach(async () => {
    await db.cancelE2EBookings();
    await db.cleanupInventory();
    // The admin test edits the desk-alert address; never let that leak into a retry or the next run.
    const [row] = await db.rows<{ value: Record<string, unknown> }>("bk_settings", "select=value&key=eq.messaging");
    if (row?.value && ("notify_email" in row.value || "notify_new_booking" in row.value)) {
      const { notify_email: _e, notify_new_booking: _n, ...rest } = row.value;
      await db.patch("bk_settings", "key=eq.messaging", { value: rest });
    }
  });

  test("admin: dashboard, calendar, blocks, reservations, cancel, rates, settings, messaging, audit", async ({ page }) => {
    // A website booking to find in the back-office.
    const checkin = muscatDate(5);
    const checkout = muscatDate(7);
    const created = await db.createBooking({
      room_type_id: ROOM_TYPES.chalet,
      check_in: checkin,
      check_out: checkout,
      adults: 2,
      children: 1,
      guest_name: "E2E-Staff Guest",
      guest_phone: "+96894444444",
      guest_email: "e2e-staff@example.com",
      preferred_lang: "en",
      source: "website",
    });
    expect(created.status).toBe(200);
    const booking = created.body as { id: string; ref: string };

    await loginAs(page, "admin");
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    // Property overview loaded (no "not configured" error) and the sidebar has Settings.
    await expect(page.getByText("not_configured")).toHaveCount(0);
    await expect(page.locator("nav").getByRole("link", { name: "Settings" })).toBeVisible();

    // Calendar: 50 room rows + the booking created above (unassigned → type lane).
    await page.goto(`/calendar?from=${muscatDate(4)}`);
    const roomLabels = page.locator("div.sticky span.truncate").filter({ hasText: /^(\d{3}|C\d{2})$/ });
    await expect(roomLabels).toHaveCount(50);
    await expect(page.locator(`[title^="${booking.ref}"]`).first()).toBeVisible();

    // Blocks: the Categories panel shows availability per room category for the chosen
    // dates; blocking a category stop-sells it → availability drops → delete → restores.
    const blockStart = muscatDate(60);
    const blockEnd = muscatDate(62);
    const before = await db.availableCount(ROOM_TYPES["deluxe-mountain-view"], blockStart, blockEnd);
    expect(before).toBe(14);
    await page.goto("/blocks");
    await page.locator("#cat-start").fill(blockStart);
    await page.locator("#cat-nights").fill("2");
    const catRow = page.getByTestId("category-row").filter({ hasText: "Deluxe Room — Mountain & Sunset View" });
    await expect(catRow.getByTestId("category-available")).toHaveText("14");
    await expect(catRow).toContainText("/ 14");
    await expect(catRow).toContainText("On sale");
    await catRow.getByRole("button", { name: "Block category" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("#bc-reason").fill("e2e stop sell from UI");
    await dialog.getByRole("button", { name: "Block category" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("e2e stop sell from UI")).toBeVisible();
    await expect(catRow.getByTestId("category-available")).toHaveText("0");
    await expect(catRow).toContainText("Blocked");
    await expect(catRow.getByRole("button", { name: "Block category" })).toBeDisabled();
    expect(await db.availableCount(ROOM_TYPES["deluxe-mountain-view"], blockStart, blockEnd)).toBe(0);
    const [blockRow] = await db.rows<{ id: string; kind: string; room_type_id: string; end_date: string }>("bk_inventory_blocks", "select=*&reason=eq.e2e%20stop%20sell%20from%20UI");
    expect(blockRow.kind).toBe("stop_sell");
    expect(blockRow.end_date).toBe(blockEnd);

    page.once("dialog", (d) => d.accept());
    await page
      .getByRole("row")
      .filter({ hasText: "e2e stop sell from UI" })
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(page.getByText("e2e stop sell from UI")).toHaveCount(0);
    expect(await db.availableCount(ROOM_TYPES["deluxe-mountain-view"], blockStart, blockEnd)).toBe(14);
    const audit = await db.rows<{ action: string }>("bk_audit_log", `select=action&entity_id=eq.${blockRow.id}&order=created_at.asc`);
    expect(audit.map((a) => a.action)).toEqual(["block.create", "block.delete"]);

    // Reservations list → detail → cancel with reason.
    await page.goto("/reservations?q=E2E-Staff");
    await expect(page.getByRole("link", { name: booking.ref })).toBeVisible();
    await page.getByRole("link", { name: booking.ref }).click();
    await page.waitForURL(`**/reservations/${booking.id}`);
    await expect(page.getByText("E2E-Staff Guest").first()).toBeVisible();
    await page.getByRole("button", { name: "Cancel booking" }).click();
    const cancelDialog = page.getByRole("dialog");
    await cancelDialog.locator("#cancel-reason").fill("e2e");
    await cancelDialog.getByRole("button", { name: "Yes, cancel" }).click();
    await expect(cancelDialog).toBeHidden();
    await expect
      .poll(async () => (await db.rows<{ status: string }>("bk_bookings", `select=status&id=eq.${booking.id}`))[0]?.status)
      .toBe("cancelled");
    const sched = await db.rows<{ kind: string; status: string }>("bk_scheduled_messages", `select=kind,status&booking_id=eq.${booking.id}`);
    expect(sched).toHaveLength(8);
    expect(sched.filter((s) => s.kind !== "confirmation").every((s) => s.status === "cancelled")).toBe(true);
    await expect(page.getByText(/Cancelled/).first()).toBeVisible();

    // Rates month grid, settings, messaging, audit.
    await page.goto("/rates");
    await expect(page.getByRole("heading", { name: "Rates" }).first()).toBeVisible();
    await expect(page.locator("table").first()).toBeVisible();
    await expect(page.getByText("Weekend (Thu & Fri nights) +20%").first()).toBeVisible();

    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Settings" }).first()).toBeVisible();
    await expect(page.getByText("You don't have access to this page")).toHaveCount(0);

    await page.goto("/messaging");
    await expect(page.getByRole("heading", { name: "Messaging" }).first()).toBeVisible();
    await expect(page.getByText(booking.ref).first()).toBeVisible();

    // New-booking alert card: default address, save a second one, persisted in bk_settings, then restore.
    const alertCard = page.getByTestId("staff-alert");
    await expect(alertCard.getByText("New-booking alert")).toBeVisible();
    const alertInput = alertCard.locator("#staff-alert-email");
    await expect(alertInput).toHaveValue("reservations@samahotel.net, operations@samahotel.net");
    await expect(alertCard.getByRole("button", { name: "Save" })).toBeDisabled();
    await alertInput.fill("reservations@samahotel.net, operations@samahotel.net, manager@sama.test");
    await alertCard.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("New-booking alert saved")).toBeVisible();
    const messagingSetting = async () => (await db.rows<{ value: { notify_email?: string; notify_new_booking?: boolean } }>("bk_settings", "select=value&key=eq.messaging"))[0]?.value;
    await expect.poll(async () => (await messagingSetting())?.notify_email).toBe("reservations@samahotel.net, operations@samahotel.net, manager@sama.test");
    expect((await messagingSetting())?.notify_new_booking).toBe(true);
    // A bad address is flagged as you type and refused by the server (bilingual code, not the typed text).
    await alertInput.fill("not-an-address");
    await expect(alertCard.getByText("Not an email address: not-an-address")).toBeVisible();
    await alertCard.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("One of the entries is not an email address.")).toBeVisible();
    // Typing the default list with other separators stores the same value — the field then shows the stored form and Save goes quiet.
    await alertInput.fill("reservations@samahotel.net;operations@samahotel.net");
    await alertCard.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("New-booking alert saved")).toBeVisible();
    await expect(alertInput).toHaveValue("reservations@samahotel.net, operations@samahotel.net");
    await expect(alertCard.getByRole("button", { name: "Save" })).toBeDisabled();
    await expect.poll(async () => (await messagingSetting())?.notify_email).toBe("reservations@samahotel.net, operations@samahotel.net");
    // Send test goes to the typed addresses, is logged as a test, and does not change the saved list.
    await alertInput.fill("me@sama.test");
    await alertCard.getByRole("button", { name: "Send test" }).click();
    await expect(page.getByText("Email is not configured on this deployment (RESEND_API_KEY), so nothing was sent.")).toBeVisible();
    const testRows = await db.rows<{ booking_id: string | null; status: string; payload: { test?: boolean; subject?: string } }>(
      "bk_message_log",
      "select=booking_id,status,payload&kind=eq.staff_new_booking&recipient=eq.me@sama.test"
    );
    expect(testRows.length).toBeGreaterThanOrEqual(1);
    expect(testRows[0]).toMatchObject({ booking_id: null, status: "test" });
    expect(testRows[0].payload.test).toBe(true);
    expect(testRows[0].payload.subject?.startsWith("TEST · ")).toBe(true);
    expect((await messagingSetting())?.notify_email).toBe("reservations@samahotel.net, operations@samahotel.net");
    // The switch saves at once.
    const alertSwitch = alertCard.getByRole("switch");
    await alertSwitch.click();
    await expect.poll(async () => (await messagingSetting())?.notify_new_booking).toBe(false);
    await expect(alertCard.getByText("Off", { exact: true })).toBeVisible();
    await alertSwitch.click();
    await expect.poll(async () => (await messagingSetting())?.notify_new_booking).toBe(true);

    await page.goto("/audit");
    await expect(page.getByRole("heading", { name: "Audit log" }).first()).toBeVisible();
    const cancelRow = page.getByRole("row").filter({ hasText: "booking.cancel" }).filter({ hasText: booking.id.slice(0, 8) });
    await expect(cancelRow).toHaveCount(1);
    // The SQL-written cancel row has no actor_email; the page resolves the actor to a staff name.
    await expect(cancelRow).toContainText("Sama Admin");
    await expect(cancelRow).not.toContainText("40000000");
  });

  test("front desk: new walk-in booking today → assign room → check in → check out; CSV export", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/reservations/new");
    await expect(page.getByRole("heading", { name: "New booking" })).toBeVisible();
    await page.locator("#n-type").selectOption(ROOM_TYPES["deluxe-mountain-view"]);
    await page.locator("#n-in").fill(muscatDate(0));
    await page.locator("#n-out").fill(muscatDate(1));
    // Free rooms load for the dates; pick the first one.
    const roomSelect = page.locator("#n-room");
    await expect(roomSelect).toBeEnabled();
    await expect.poll(async () => roomSelect.locator("option").count()).toBeGreaterThan(1);
    const roomNumber = await roomSelect.locator("option").nth(1).innerText();
    await roomSelect.selectOption({ index: 1 });
    await page.locator("#n-name").fill("E2E-Walk In");
    await page.locator("#n-local").fill("97777777");
    await page.locator("#n-source").selectOption("walk_in");

    // Add-ons: APEX Zipline ×1 with a note → the live quote gains the line.
    const zipline = page.getByTestId("addon-apex-zipline");
    await zipline.getByRole("button", { name: /More/ }).click();
    await expect(page.getByTestId("addon-qty-apex-zipline")).toHaveText("1");
    await page.locator("#n-addon-note-apex-zipline").fill("Sunday 10:00, one rider under 16");
    await expect(page.getByTestId("quote-addons")).toContainText("APEX Zipline ×1");
    await expect(page.getByTestId("quote-addons")).toContainText("OMR 5.000");

    await page.locator('form button[type="submit"]').click();
    await page.waitForURL(/\/reservations\/[0-9a-f-]{36}$/);
    const id = page.url().split("/").pop()!;
    const [row] = await db.rows<{ ref: string; status: string; source: string; room_id: string | null; total_omr: number; addons_omr: number; guest_phone: string }>(
      "bk_bookings",
      `select=ref,status,source,room_id,total_omr,addons_omr,guest_phone&id=eq.${id}`
    );
    expect(row.source).toBe("walk_in");
    expect(row.status).toBe("confirmed");
    expect(row.room_id).not.toBeNull();
    expect(row.guest_phone).toBe("+96897777777");
    expect(Number(row.total_omr)).toBeGreaterThan(0);
    expect(Number(row.addons_omr)).toBe(5);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(row.ref);
    await expect(page.getByText("1 night", { exact: false }).first()).toBeVisible();
    await expect(page.locator("#s-room")).toHaveValue(row.room_id!);
    expect(roomNumber).toMatch(/^\d{3}/);

    // Detail shows the add-on line (requested) with its note; confirming it flips the badge and the DB row.
    const lines = await db.rows<{ id: string; addon_id: string; quantity: number; status: string; note: string | null; total_omr: number }>(
      "bk_booking_addons",
      `select=id,addon_id,quantity,status,note,total_omr&booking_id=eq.${id}`
    );
    expect(lines).toHaveLength(1);
    expect(lines[0].addon_id).toBe(ADDONS["apex-zipline"]);
    expect(lines[0].quantity).toBe(1);
    expect(lines[0].status).toBe("requested");
    expect(lines[0].note).toBe("Sunday 10:00, one rider under 16");
    expect(Number(lines[0].total_omr)).toBe(5);
    const addonCard = page.getByTestId("booking-addons");
    await expect(addonCard).toContainText("APEX Zipline");
    await expect(addonCard).toContainText("Sunday 10:00, one rider under 16");
    await expect(addonCard.getByTestId("addon-status")).toHaveText("Requested");
    await expect(page.getByTestId("money-addons")).toHaveText("OMR 5.000");
    await addonCard.getByRole("button", { name: "Confirm" }).click();
    await expect(addonCard.getByTestId("addon-status")).toHaveText("Confirmed");
    await expect.poll(async () => (await db.rows<{ status: string }>("bk_booking_addons", `select=status&id=eq.${lines[0].id}`))[0]?.status).toBe("confirmed");
    // Zipline row icon on the list.
    await page.goto("/reservations?q=E2E-Walk");
    await expect(page.getByRole("row").filter({ hasText: row.ref }).getByTestId("row-activity")).toBeVisible();
    await page.goto(`/reservations/${id}`);

    // Same-day arrival → check in, then check out.
    await page.getByRole("button", { name: "Check in", exact: true }).click();
    await expect.poll(async () => (await db.rows<{ status: string }>("bk_bookings", `select=status&id=eq.${id}`))[0]?.status).toBe("checked_in");
    await expect(page.getByRole("button", { name: "Check out", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Check out", exact: true }).click();
    await expect.poll(async () => (await db.rows<{ status: string }>("bk_bookings", `select=status&id=eq.${id}`))[0]?.status).toBe("checked_out");
    const mirror = await db.rows<{ status: string }>("bookings", `select=status&id=eq.${id}`);
    expect(mirror[0]?.status).toBe("Completed");
    const audit = await db.rows<{ action: string }>("bk_audit_log", `select=action&entity_id=eq.${id}&order=created_at.asc`);
    expect(audit.map((a) => a.action)).toEqual(["booking.create", "booking.addon_status", "booking.check_in", "booking.check_out"]);
    // Back-office bookings alert the desk too.
    const deskAlert = await db.rows<{ status: string; recipient: string; payload: { source?: string } }>(
      "bk_message_log",
      `select=status,recipient,payload&booking_id=eq.${id}&kind=eq.staff_new_booking`
    );
    expect(deskAlert.length).toBeGreaterThanOrEqual(1);
    const toDesk = deskAlert.find((r) => r.recipient === "reservations@samahotel.net");
    expect(toDesk).toMatchObject({ status: "stubbed" });
    expect(toDesk?.payload.source).toBe("walk_in");

    // CSV export (super_admin only) covers the booking and its add-ons.
    const csv = await page.request.get(`/reservations/export?from=${muscatDate(0)}&to=${muscatDate(0)}`);
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    const text = await csv.text();
    const header = text.split("\n")[0];
    expect(header).toMatch(/ref/i);
    expect(header.split(",")).toEqual(expect.arrayContaining(["addons", "addons_omr"]));
    const line = text.split(/\r?\n/).find((l) => l.includes(row.ref));
    expect(line).toContain("APEX Zipline ×1");
    expect(line).toContain("5.000");
  });

  test("admin: /addons catalogue lists the seeded meals and add-ons; edit dialog validates JSON; transfers show on dashboard + list", async ({ page }) => {
    await loginAs(page, "admin");
    await page.goto("/addons");
    await expect(page.getByRole("heading", { name: "Add-ons" }).first()).toBeVisible();
    await expect(page.locator("nav").getByRole("link", { name: "Add-ons" })).toBeVisible();
    const rows = page.getByTestId("addon-row");
    await expect(rows).toHaveCount(6);
    await expect(rows.nth(0)).toContainText("Breakfast");
    await expect(rows.nth(0)).toContainText("per room, per night");
    await expect(rows.nth(3)).toContainText("APEX Zipline");
    await expect(rows.nth(3)).toContainText("OMR 5.000");
    await expect(rows.nth(3)).toContainText("per person");
    await expect(rows.nth(4)).toContainText("4WD transfer up");
    await expect(rows.nth(5)).toContainText("4WD transfer down");
    await expect(rows.nth(5)).toContainText("OMR 15.000");

    // Edit: invalid JSON blocks the save; a valid edit is persisted + audited (the seed row is restored after).
    const [original] = await db.rows<{ tagline_en: string; details: Record<string, unknown> }>("bk_addons", `select=tagline_en,details&id=eq.${ADDONS["apex-zipline"]}`);
    await rows.nth(3).getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("#ad-slug")).toHaveValue("apex-zipline");
    await dialog.locator("#ad-details").fill("{not json");
    await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    await dialog.locator("#ad-details").fill(JSON.stringify({ ...original.details, e2e: true }));
    await dialog.locator("#ad-tag-en").fill("E2E tagline");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect
      .poll(async () => (await db.rows<{ tagline_en: string; details: Record<string, unknown> }>("bk_addons", `select=tagline_en,details&id=eq.${ADDONS["apex-zipline"]}`))[0])
      .toEqual({ tagline_en: "E2E tagline", details: { ...original.details, e2e: true } });
    const audit = await db.rows<{ action: string; diff: Record<string, unknown> }>("bk_audit_log", `select=action,diff&entity_id=eq.${ADDONS["apex-zipline"]}&order=created_at.desc`);
    expect(audit[0]?.action).toBe("addon.update");
    expect(audit[0]?.diff).toHaveProperty("tagline_en");
    await db.patch("bk_addons", `id=eq.${ADDONS["apex-zipline"]}`, { tagline_en: original.tagline_en, details: original.details });

    // New add-on with a duplicate slug is refused.
    await page.getByRole("button", { name: "New add-on" }).first().click();
    const create = page.getByRole("dialog");
    await create.locator("#ad-name-en").fill("E2E Dup");
    await create.locator("#ad-name-ar").fill("تكرار");
    await create.locator("#ad-slug").fill("apex-zipline");
    await create.locator("#ad-price").fill("1");
    await create.getByRole("button", { name: "Add" }).click();
    await expect(create.getByRole("alert")).toContainText(/slug already exists/);
    await page.keyboard.press("Escape");

    // A booking arriving today with both transfers → dashboard pickup tag, list icon + "Has transfer" chip.
    const created = await db.createBooking({
      room_type_id: ROOM_TYPES.chalet,
      check_in: muscatDate(0),
      check_out: muscatDate(1),
      adults: 2,
      children: 0,
      guest_name: "E2E-Transfer Guest",
      guest_phone: "+96893333333",
      preferred_lang: "en",
      source: "phone",
      addons: [
        { slug: "transfer-up", quantity: 1, note: "Checkpoint 13:30" },
        { slug: "transfer-down", quantity: 1 },
      ],
    });
    expect(created.status).toBe(200);
    const booking = created.body as { id: string; ref: string; addons_omr: number; total_omr: number };
    expect(Number(booking.addons_omr)).toBe(30);

    await page.goto("/dashboard");
    const arrival = page.locator("li").filter({ hasText: booking.ref });
    await expect(arrival.getByTestId("movement-pickup")).toContainText("4WD pickup");

    await page.goto("/reservations?transfer=1");
    await expect(page.getByRole("row").filter({ hasText: booking.ref }).getByTestId("row-transfer")).toBeVisible();
    await expect(page.getByRole("button", { name: "Has transfer" })).toHaveAttribute("aria-pressed", "true");
    // Cancelling the line takes the transfer out of the total; cancelling the booking cancels the rest.
    await page.goto(`/reservations/${booking.id}`);
    const card = page.getByTestId("booking-addons");
    await expect(card.getByTestId("booking-addon-line")).toHaveCount(2);
    await card.getByTestId("booking-addon-line").nth(1).getByRole("button", { name: "Cancel" }).click();
    await expect(card.getByTestId("booking-addon-line").nth(1).getByTestId("addon-status")).toHaveText("Cancelled");
    await expect.poll(async () => Number((await db.rows<{ addons_omr: number }>("bk_bookings", `select=addons_omr&id=eq.${booking.id}`))[0]?.addons_omr)).toBe(15);
    const [after] = await db.rows<{ total_omr: number }>("bk_bookings", `select=total_omr&id=eq.${booking.id}`);
    expect(Number(after.total_omr)).toBe(Number(booking.total_omr) - 15);
    await db.rpc("bk_cancel_booking", { p_booking_id: booking.id, p_reason: "e2e" });
    const statuses = await db.rows<{ status: string }>("bk_booking_addons", `select=status&booking_id=eq.${booking.id}`);
    expect(statuses.every((s) => s.status === "cancelled")).toBe(true);
  });

  test("admin: /website controls the guest site — library photo, copy override, announcement, section toggle, reset", async ({ page }) => {
    // Start from the shipped defaults whatever an earlier run left behind.
    await db.delete("bk_settings", "key=eq.site");
    await loginAs(page, "admin");
    await page.goto("/website");
    await expect(page.getByRole("heading", { name: "Website" }).first()).toBeVisible();
    await expect(page.locator("nav").getByRole("link", { name: "Website" })).toBeVisible();

    // Photos: every slot starts on its built-in default; picking from the library marks it custom.
    await expect(page.getByText("Custom", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Library" }).first().click();
    const picker = page.getByRole("dialog");
    await expect(picker.getByRole("heading", { name: /Choose from the hotel photos/ })).toBeVisible();
    await picker.locator('button[title="/images/hotel/viewpoint.jpg"]').click();
    await expect(page.getByText("Custom", { exact: true })).toHaveCount(1);
    const [siteRow] = await db.rows<{ value: { images: Record<string, string> } }>("bk_settings", "select=value&key=eq.site");
    expect(siteRow.value.images.brand_logo).toBe("/images/hotel/viewpoint.jpg");

    // Words: an override replaces the built-in hero title on the guest home; the announcement bar appears.
    await page.getByRole("tab", { name: "Words" }).click();
    await page.locator("#copy-hero_title-en").fill("E2E: a quiet house on the Green Mountain");
    await page.locator("#copy-announcement-en").fill("E2E announcement");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved")).toBeVisible();

    // Sections: switching the closing band off removes it from the home page.
    await page.getByRole("tab", { name: "Sections" }).click();
    await page.getByRole("switch", { name: "Closing photo band" }).click();
    await expect(page.getByRole("switch", { name: "Closing photo band" })).toHaveAttribute("aria-checked", "false");
    await expect.poll(async () => (await db.rows<{ value: { sections: Record<string, boolean> } }>("bk_settings", "select=value&key=eq.site"))[0]?.value.sections.closing).toBe(false);

    // The rendered guest home (not the raw HTML: the flight payload carries every translation string).
    const guest = await page.context().newPage();
    await guest.goto("/en");
    await expect(guest.locator("h1").first()).toHaveText("E2E: a quiet house on the Green Mountain");
    await expect(guest.locator(".g-announce")).toContainText("E2E announcement");
    await expect(guest.locator("#home-closing")).toHaveCount(0);

    // Reset everything: default photo, empty words, section back on.
    await page.getByRole("switch", { name: "Closing photo band" }).click();
    await expect.poll(async () => (await db.rows<{ value: { sections: Record<string, boolean> } }>("bk_settings", "select=value&key=eq.site"))[0]?.value.sections.closing).toBe(true);
    await page.getByRole("tab", { name: "Words" }).click();
    await page.locator("#copy-hero_title-en").fill("");
    await page.locator("#copy-announcement-en").fill("");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved")).toBeVisible();
    await page.getByRole("tab", { name: "Photos" }).click();
    await page.getByRole("button", { name: "Default" }).first().click();
    await expect(page.getByText("Custom", { exact: true })).toHaveCount(0);
    const [after] = await db.rows<{ value: { images: Record<string, string>; copy: Record<string, string>; sections: Record<string, boolean> } }>("bk_settings", "select=value&key=eq.site");
    expect(after.value.images).toEqual({});
    expect(after.value.copy).toEqual({});
    expect(after.value.sections.closing).toBe(true);
    await guest.goto("/en");
    await expect(guest.locator("#home-closing")).toHaveText("The mountain is waiting");
    await expect(guest.locator(".g-announce")).toHaveCount(0);
    await guest.close();
  });

  test("front desk: /rooms cards set the price per night and the rooms for sale online", async ({ page }) => {
    const type = ROOM_TYPES["sama-suite-city-view"];
    await loginAs(page, "desk", "/rooms");
    const price = page.locator(`#base-rate-${type}`);
    const online = page.locator(`#online-limit-${type}`);
    try {
      await expect(price).toHaveValue("85");
      await price.fill("92.5");
      await price.press("Enter");
      await expect.poll(async () => Number((await db.rows<{ base_rate_omr: number }>("bk_room_types", `select=base_rate_omr&id=eq.${type}`))[0].base_rate_omr)).toBe(92.5);

      await expect(online).toHaveValue("");
      await online.fill("1");
      await online.press("Enter");
      await expect.poll(async () => (await db.rows<{ online_limit: number | null }>("bk_room_types", `select=online_limit&id=eq.${type}`))[0].online_limit).toBe(1);
    } finally {
      await db.patch("bk_room_types", `id=eq.${type}`, { base_rate_omr: 85, online_limit: null });
    }
  });

  test("reservation_desk: rooms, rates, add-ons and daily lists open; settings, analytics and reports do not", async ({ page }) => {
    await loginAs(page, "desk");
    await expect(page).toHaveURL(/\/dashboard/);
    const nav = page.locator("nav");
    await expect(nav.getByRole("link", { name: "Reservations" })).toBeVisible();
    for (const name of ["Rooms", "Rates", "Add-ons", "Arrivals & departures"]) await expect(nav.getByRole("link", { name })).toBeVisible();
    for (const name of ["Settings", "Website", "Analytics", "Reports"]) await expect(nav.getByRole("link", { name })).toHaveCount(0);

    for (const path of ["/settings", "/audit", "/website", "/analytics", "/reports"]) {
      await page.goto(path);
      await expect(page.getByText("You don't have access to this page")).toBeVisible();
    }
    // Admin-only exports refuse the desk role; the front-desk list export is allowed.
    expect((await page.request.get("/reports/export?type=revenue&format=csv")).status()).toBe(403);
    expect((await page.request.get("/reports/export?type=guests&format=xlsx")).status()).toBe(403);
    expect((await page.request.get(`/reports/export?type=daily&from=${muscatDate(0)}&format=csv`)).status()).toBe(200);

    // Pages now open to the front desk.
    for (const [path, heading] of [
      ["/rooms", "Rooms"],
      ["/rates", "Rates"],
      ["/addons", "Add-ons"],
      ["/daily-lists", "Arrivals & departures"],
      ["/reservations", "Reservations"],
      ["/blocks", "Blocks"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading }).first()).toBeVisible();
      await expect(page.getByText("You don't have access to this page")).toHaveCount(0);
    }
    await page.goto("/messaging");
    await expect(page.getByTestId("staff-alert").locator("#staff-alert-email")).toBeDisabled();
    await expect(page.getByTestId("staff-alert").getByRole("button", { name: "Save" })).toHaveCount(0);
  });

  test("admin: website visits feed analytics; reports download as Excel and CSV; daily lists show arrivals", async ({ page }) => {
    // A short website journey, sent the way the guest-site beacon sends it.
    const sid = `e2e-${Date.now()}`;
    const journey = ["/en", "/en/book", "/en/book/chalet", "/en/booking/SAMA-26-E2E001"];
    for (const path of journey) {
      const r = await page.request.post("/api/bk/track", { data: { kind: "pageview", path, sid, referrer: "https://www.google.com/" } });
      expect(r.status()).toBe(204);
    }
    await page.request.post("/api/bk/track", { data: { kind: "booking_review", path: "/en/book/chalet", sid, room: "chalet", referrer: "https://www.google.com/" } });

    const checkin = muscatDate(3);
    const created = await db.createBooking({
      room_type_id: ROOM_TYPES.chalet,
      check_in: checkin,
      check_out: muscatDate(5),
      adults: 2,
      children: 0,
      guest_name: "E2E-Report Guest",
      guest_phone: "+96895555555",
      guest_email: "e2e-report@example.com",
      preferred_lang: "en",
      source: "website",
    });
    expect(created.status).toBe(200);

    await loginAs(page, "admin", "/analytics?range=7d");
    await expect(page.getByRole("heading", { name: "Analytics" }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Website traffic" })).toBeVisible();
    for (const step of ["sessions", "results", "booking", "review", "confirmed"]) {
      await expect(page.getByTestId(`funnel-${step}`).locator("b")).not.toHaveText("0");
    }
    await expect(page.getByText("Google").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Revenue & occupancy" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Booking patterns" })).toBeVisible();
    await page.goto("/analytics?range=next30");
    await expect(page.getByText("Chalet").first()).toBeVisible();

    await page.goto("/reports");
    for (const t of ["reservations", "revenue", "guests", "addons"]) await expect(page.getByTestId(`report-${t}`)).toBeVisible();
    const xlsx = await page.request.get(`/reports/export?type=revenue&from=${muscatDate(0)}&to=${muscatDate(10)}&format=xlsx`);
    expect(xlsx.status()).toBe(200);
    expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
    expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK"); // zip container
    const csv = await page.request.get(`/reports/export?type=reservations&basis=created&from=${muscatDate(0)}&to=${muscatDate(0)}&status=live&format=csv`);
    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("E2E-Report Guest");
    const guests = await page.request.get(`/reports/export?type=guests&from=${checkin}&to=${checkin}&format=csv`);
    expect(await guests.text()).toContain("+96895555555");

    await page.goto(`/daily-lists?date=${checkin}`);
    await expect(page.getByTestId("list-arrivals")).toContainText("E2E-Report Guest");
    await expect(page.getByTestId("list-inhouse")).toContainText("E2E-Report Guest");
    await page.goto(`/daily-lists?date=${muscatDate(5)}`);
    await expect(page.getByTestId("list-departures")).toContainText("E2E-Report Guest");
  });
});
