/** The label in the language of the user; empty when Dataverse sends none. */
export function userLabel(label: { UserLocalizedLabel?: { Label: string } | null } | null | undefined): string {
  return label?.UserLocalizedLabel?.Label ?? '';
}
