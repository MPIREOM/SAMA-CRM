import { describe, expect, it } from "vitest";
import { pageMetadata } from "../metadata";

const page = { locale: "ar" as const, path: "/", title: "Search title", description: "Search description", image: "/photo.jpg" };

describe("pageMetadata", () => {
  it("shares the page's own wording when nothing else is given", () => {
    const meta = pageMetadata(page);
    expect(meta.openGraph).toMatchObject({ title: "Search title", description: "Search description" });
  });

  it("keeps the search wording when shared links have their own", () => {
    const share = { title: "Shared title", description: "Shared description" };
    const meta = pageMetadata({ ...page, share });
    expect(meta).toMatchObject({ title: "Search title", description: "Search description" });
    expect(meta.openGraph).toMatchObject({ ...share, images: [{ url: "/photo.jpg" }] });
    expect(meta.twitter).toMatchObject({ ...share, images: ["/photo.jpg"] });
  });
});
