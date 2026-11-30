/**
 * The aliases file: the hand-edited source of truth for merging names.
 *
 *   self: "Doe, Jane"            # your own author node (optional)
 *   members: ["Doe, Jane", "Okafor, Chidi"]  # lab graphs: highlight these people
 *   title: "Jane Doe — Research" # optional
 *   authors:
 *     - name: "Doe, Jane"
 *       aliases: ["Doe, J.", "Doe, J. A."]
 *       url: https://example.org
 *       orcid: 0000-0002-1825-0097     # profile links, shown on the person's card
 *       scholar: abcdEFGHijkl          # Google Scholar user id (or profile URL)
 *       dblp: 123/4567                 # DBLP pid (or profile URL)
 *     - name: "Smith, J."
 *       distinct: ["Smith, John"]  # different people: stop flagging this pair
 *   venues:
 *     - name: NeurIPS
 *       type: conference
 *       fullName: Conference on Neural Information Processing Systems
 *       aliases: ["Advances in Neural Information Processing Systems", "NIPS"]
 *       url: https://neurips.cc
 */
import { parse as parseYaml } from "yaml";

export interface AuthorAlias {
  name: string;
  aliases?: string[];
  distinct?: string[];
  url?: string;
  orcid?: string;
  scholar?: string;
  dblp?: string;
}

export interface VenueAlias {
  name: string;
  type?: "conference" | "journal";
  fullName?: string;
  aliases?: string[];
  distinct?: string[];
  url?: string;
}

export interface AliasConfig {
  self?: string;
  /** Lab or group graphs: the group's members, highlighted like `self`. */
  members?: string[];
  title?: string;
  authors?: AuthorAlias[];
  venues?: VenueAlias[];
}

export function parseAliasConfig(text: string): AliasConfig {
  const data = (parseYaml(text) ?? {}) as AliasConfig;
  if (typeof data !== "object" || Array.isArray(data)) {
    throw new Error("aliases file must be a YAML mapping");
  }
  for (const section of ["authors", "venues"] as const) {
    const list = data[section];
    if (list !== undefined && !Array.isArray(list)) {
      throw new Error(`aliases file: '${section}' must be a list`);
    }
    for (const item of list ?? []) {
      if (!item || typeof item.name !== "string") {
        throw new Error(`aliases file: every entry in '${section}' needs a 'name'`);
      }
    }
  }
  return data;
}
