import { expect, test } from "@playwright/test";
import { LANG_COOKIE } from "../src/lib/i18n";
import { MOCK_URL, MockDb, loginAs } from "./helpers";

// Photos from the WhatsApp inbox. No provider is configured in this run (see
// scripts/e2e-local.mjs), so a send is always refused: what is checked is the
// composer, the storage and that nothing is lost.

const JPG = "public/images/hotel/aerial-canyon.jpg";
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

test.describe("inbox photos", () => {
  let db: MockDb;
  let open: string;
  let closed: string;

  test.beforeEach(async ({ request, page }) => {
    db = new MockDb(request);
    await db.reset();
    const guests = await db.insert<{ id: string }>("contacts", [
      { name: "E2E-Open", phone: "+96890000001", lang: "en", consent: false, last_inbound_at: hoursAgo(1) },
      { name: "E2E-Closed", phone: "+96890000002", lang: "en", consent: false, last_inbound_at: hoursAgo(30) },
    ]);
    [open, closed] = guests.map((g) => g.id);
    await loginAs(page, "desk");
  });

  test("picks, previews and removes a photo; a refused send keeps it", async ({ page, request }) => {
    await page.goto(`/inbox?contact=${open}`);
    await page.getByTestId("photo-input").setInputFiles({ name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
    await expect(page.getByText("can't be opened as a photo")).toBeVisible();

    await page.getByTestId("photo-input").setInputFiles(JPG);
    await expect(page.getByText("Photo ready to send")).toBeVisible();
    await page.getByRole("button", { name: "Remove the photo" }).click();
    await expect(page.getByText("Photo ready to send")).toHaveCount(0);

    await page.getByTestId("photo-input").setInputFiles(JPG);
    await page.getByPlaceholder("Add a caption (optional)").fill("The hotel");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("The photo could not be sent")).toBeVisible();
    await expect(page.getByText("Photo ready to send")).toBeVisible();
    await expect(page.getByPlaceholder("Add a caption (optional)")).toHaveValue("The hotel");

    // Logged as failed; staff can open the photo, a visitor cannot.
    const [row] = await db.rows<{ status: string; body: string }>("messages", `select=status,body&contact_id=eq.${open}`);
    expect(row.status).toBe("failed");
    const address = /^\[photo\] (\S+)\nThe hotel$/.exec(row.body)?.[1] ?? "";
    expect((await page.request.get(address)).headers()["content-type"]).toBe("image/jpeg");
    expect((await request.get(address)).status()).toBe(401);
    expect((await request.get(`${MOCK_URL}/storage/v1/object/public/chat-photos/x.jpg`)).ok()).toBe(false);
  });

  test("says why there is no photo once the 24 hours are over", async ({ page }) => {
    await page.goto(`/inbox?contact=${closed}`);
    await page.getByRole("button", { name: "Add a photo" }).click();
    await expect(page.getByText("only allows photos within 24 hours")).toBeVisible();
  });

  test("on a phone the list and the chat take turns", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto(`/inbox?contact=${open}`);
    await expect(page.getByRole("button", { name: "Add a photo" })).toBeInViewport();
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(page.getByPlaceholder("Search name or phone…")).toBeInViewport();
    await expect(page.getByRole("button", { name: "Add a photo" })).toBeHidden();
  });

  test("a message missed while the phone showed another app appears on return", async ({ page }) => {
    await page.goto(`/inbox?contact=${open}`);
    await expect(page.getByPlaceholder("Type a message…")).toBeVisible();
    await db.insert("messages", [{ contact_id: open, direction: "inbound", channel: "whatsapp", status: "received", body: "We will arrive late", sent_at: hoursAgo(0) }]);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.getByText("We will arrive late").last()).toBeVisible({ timeout: 5_000 });
  });

  for (const lang of ["en", "ar"]) {
    test(`on a phone the label covers neither the name nor the number, and the page fits (${lang})`, async ({ page, context, baseURL }) => {
      await context.addCookies([{ name: LANG_COOKIE, value: lang, url: baseURL! }]);
      const [guest] = await db.insert<{ id: string }>("contacts", [
        { name: "Abdulrahman bin Mohammed Al Nabhani Al Kharusi", phone: "+971500000003", lang, consent: false, last_inbound_at: hoursAgo(1) },
      ]);
      for (const width of [320, 390, 430, 768, 1100]) {
        await page.setViewportSize({ width, height: 700 });
        await page.goto(`/inbox?contact=${guest.id}`);
        const box = async (l: ReturnType<typeof page.locator>) => (await l.first().boundingBox())!;
        const phone = await box(page.locator("p span[dir=ltr]").filter({ hasText: "+971500000003" }));
        const label = await box(page.getByText(/Window open|النافذة مفتوحة/));
        const apart = phone.x + phone.width <= label.x || label.x + label.width <= phone.x || phone.y + phone.height <= label.y;
        expect(apart, `at ${width}`).toBe(true);
        expect(await page.evaluate(() => [document.documentElement, document.querySelector("main")!].map((e) => e.scrollHeight - e.clientHeight))).toEqual([0, 0]);
      }
    });
  }
});
