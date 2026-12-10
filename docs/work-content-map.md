# Work page content map

This document maps the public Work UI to the dashboard fields, API payloads, and database tables. It is based on the portfolio listing and detail page layout shared by the frontend team.

## Content and publishing model

- A **category** is a reusable filter across Work items. It lives in `work_categories` and is assigned through `work_item_categories`.
- **Tags** belong to one Work item and keep their own order in `work_tags`. They are not categories.
- **Card status** (`work_items.status`) controls whether the listing card is visible.
- **Page status** (`work_items.page_published`) controls whether the detail page is published. The page is public only when the card is published, the page is published, `has_page` is enabled, and the item is mapped to that website.
- Website mappings live in `content_site_mappings` with entity type `WORK`.
- Ordered content is stored in typed child tables. The `position` column preserves the order entered in the dashboard.

## Listing card

| UI content                | Dashboard field                                           | Storage                                                            |
| ------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------ |
| Client name               | Client                                                    | `work_items.client`                                                |
| Sector/product-type badge | Sector (free text, for example `HR platform · SaaS`)      | `work_items.sector`                                                |
| Filter categories         | Selected reusable Work categories                         | `work_item_categories` → `work_categories`                         |
| Headline and short copy   | Headline, Summary                                         | `work_items.headline`, `work_items.summary`                        |
| Card image or mockup      | Visual type, source, alt text, mockup, overlay title/text | `work_items.visual_*`, `work_items.mockup`, `work_items.overlay_*` |
| Featured card             | Featured on homepage                                      | `work_items.featured`                                              |
| Result chips              | Results                                                   | `work_results`                                                     |
| Technology chips          | Card technology tags                                      | `work_stack_items`                                                 |
| Per-item tags             | Work tags                                                 | `work_tags`                                                        |
| Story link                | Alternate story link label/URL                            | `work_items.story_label`, `work_items.story_href`                  |
| Card colour and order     | Card accent, Display order                                | `work_items.tone`, `work_items.sort_order`                         |

Sector is a display label, not a filter. Category filter counts on the public listing are derived from the published, website-mapped Work cards in that category. They are not manually maintained counts.

## Work detail page

The public page is assembled in this order. Section heading fields are stored in `work_sections` and returned as `sectionHeadings` by the public API.

| UI section       | Dashboard tab     | Main fields and storage                                                                                                                   |
| ---------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Hero             | Hero              | `heroEyebrow`, `heroIntro`, `heroCoverSrc`, `heroCoverAlt`, `liveUrl` on `work_items`; client, sector and tags come from the listing card |
| Facts bar        | Facts bar         | Ordered label/value pairs in `work_facts` (for example client, industry, timeline, team, platform)                                        |
| Overview         | Overview          | Section heading in `work_sections`; challenge, solution and outcome in `work_items`                                                       |
| Results          | Results           | Section heading and intro in `work_sections`; metrics in `work_results`; optional note in `work_items.results_note`                       |
| Features         | Features          | Section heading in `work_sections`; icon, title and description rows in `work_highlights`                                                 |
| Gallery          | Gallery           | Section heading in `work_sections`; ordered image, alt text and caption rows in `work_gallery_items`                                      |
| Process          | Process           | Section heading in `work_sections`; ordered title, description and duration rows in `work_process_steps`                                  |
| Tech stack       | Tech stack        | Section heading in `work_sections`; ordered groups in `work_tech_groups` and their ordered values in `work_tech_items`                    |
| Testimonial      | Testimonial & CTA | Quote, client name/role and avatar fields on `work_items`                                                                                 |
| Related projects | Related projects  | Section heading in `work_sections`; ordered links in `work_related`                                                                       |
| Search metadata  | Google & sharing  | SEO title/description in `work_items`                                                                                                     |

The public API keeps existing card and page fields. The additional `sectionHeadings` object provides editable headings for overview, results, features, gallery, process, tech stack and related projects without changing the existing content arrays.

## Editing and publishing flow

1. **Add Work** creates only a draft listing card and requires one or more categories. The editor then opens with the rest of the card fields.
2. Save each tab independently. Lists can be added, removed and reordered; the server replaces that list in a transaction and preserves the submitted order.
3. Choose websites in the Websites tab. A new item is not shown on a website until it has a mapping.
4. **Put card live** validates the listing visual and required category, then publishes the card on mapped websites.
5. Add the detail content, then **Publish the page**. The API requires at least one meaningful page section. The card can stay live while its page is hidden.
6. **Take card offline** hides both the listing card and public detail route. **Hide the page** keeps the card live and removes the detail route. Archive and delete remain separate actions.

## API ownership

- Dashboard editor: `/api/v1/admin/work` and `/api/v1/admin/work-categories`.
- Website content: `/api/v1/public/work`, `/api/v1/public/work/categories`, and `/api/v1/public/work/:slug`.
- Work category CRUD is separate from each item's ordered tag array.
- `pnpm db:seed:work-categories` seeds the five public category filters; the regular dev seed also calls it.
- Keep Case Studies separate: its tables, editor, routes and public payload are not shared with Work.
