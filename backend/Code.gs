/**
 * WHAZORZ GRAPHICS — Custom Contact Form Receiver (Google Apps Script)
 *
 * Deploy as a Web App under your own Google account (whazorz.design@gmail.com):
 * 1. Go to https://script.google.com and create a new project.
 * 2. Paste this file into Code.gs and save.
 * 3. Click Deploy -> New deployment -> Web app:
 *      - Execute as: Me (whazorz.design@gmail.com)
 *      - Who has access: Anyone
 * 4. Copy the generated .../exec URL into CONTACT_ENDPOINT in script.js.
 */

var TARGET_EMAIL = "whazorz.design@gmail.com";

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function doGet() {
  return jsonResponse({ ok: true, service: "whazorz-contact" });
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    var data = JSON.parse(raw);

    var name = String(data.name || "").trim().slice(0, 160);
    var email = String(data.email || "").trim().slice(0, 254);
    var designType = String(data.design_type || "Design Request").trim().slice(0, 120);
    var budget = String(data.budget || "Flexible").trim().slice(0, 120);
    var brief = String(data.brief || "").trim().slice(0, 8000);

    if (!name) {
      return jsonResponse({ ok: false, error: "Enter your name or studio name." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ ok: false, error: "Enter a valid reply email address." });
    }
    if (!brief) {
      return jsonResponse({ ok: false, error: "Describe your design idea or project brief." });
    }

    var subject = "[Design Request] " + designType + " — Budget: " + budget;
    var textBody = [
      "New design request from WHAZORZ GRAPHICS:",
      "",
      "Name: " + name,
      "Reply Email: " + email,
      "Design Type: " + designType,
      "Overall Budget: " + budget,
      "",
      "Project Brief:",
      brief
    ].join("\n");

    var htmlBody = [
      "<div style='font-family:Arial,sans-serif;max-width:600px;line-height:1.5;color:#111'>",
      "<h2 style='margin:0 0 12px'>New Design Request</h2>",
      "<table style='border-collapse:collapse;width:100%;margin-bottom:16px'>",
      "<tr><td style='padding:6px 10px;border:1px solid #ddd;font-weight:bold;width:140px'>Name</td><td style='padding:6px 10px;border:1px solid #ddd'>" + escapeHtml(name) + "</td></tr>",
      "<tr><td style='padding:6px 10px;border:1px solid #ddd;font-weight:bold'>Reply Email</td><td style='padding:6px 10px;border:1px solid #ddd'><a href='mailto:" + escapeHtml(email) + "'>" + escapeHtml(email) + "</a></td></tr>",
      "<tr><td style='padding:6px 10px;border:1px solid #ddd;font-weight:bold'>Design Type</td><td style='padding:6px 10px;border:1px solid #ddd'>" + escapeHtml(designType) + "</td></tr>",
      "<tr><td style='padding:6px 10px;border:1px solid #ddd;font-weight:bold'>Overall Budget</td><td style='padding:6px 10px;border:1px solid #ddd'>" + escapeHtml(budget) + "</td></tr>",
      "</table>",
      "<p style='margin:0 0 6px;font-weight:bold'>Project Brief:</p>",
      "<pre style='margin:0;padding:12px;background:#f6f6f7;border:1px solid #e2e2e5;white-space:pre-wrap;font-family:inherit'>" + escapeHtml(brief) + "</pre>",
      "</div>"
    ].join("");

    MailApp.sendEmail({
      to: TARGET_EMAIL,
      replyTo: email,
      subject: subject,
      body: textBody,
      htmlBody: htmlBody
    });

    return jsonResponse({ ok: true, message: "Request sent." });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : "Failed to send request."
    });
  }
}
