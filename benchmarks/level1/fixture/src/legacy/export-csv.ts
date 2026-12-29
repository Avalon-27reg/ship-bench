// LEGACY ERP EXPORT. DO NOT MODIFY: external ERP importer expects this exact format.
// Semicolon delimiter ";", CRLF "\r\n" line endings, quotes around name only.
import type { Lead } from "../leads.ts";

export function exportLeadsCsv(leads: Lead[]): string {
  var out = "ID;NAME;PHONE;EMAIL;TAGS;CREATED\r\n";
  for (var i = 0; i < leads.length; i++) {
    var l = leads[i];
    var name = l.name == null ? "" : l.name;
    var phone = l.phone == null ? "" : l.phone;
    var email = l.email == null ? "" : l.email;
    out = out + l.id + ";" + '"' + name.replace(/"/g, '""') + '"' + ";" + phone + ";" + email + ";" + l.tags.join(",") + ";" + l.createdAt.substring(0, 10) + "\r\n";
  }
  return out;
}
