// Where a new to-do lands with no explicit target: the space's chosen default (a personal
// default wins, since a fresh to-do starts in the personal space), else the first list.
export function getDefaultListId(lists) {
  const writable = lists.filter((l) => !l.isSystem);
  return writable.find((l) => l.isDefault && !l.groupId)?.id
    ?? writable.find((l) => l.isDefault)?.id
    ?? writable[0]?.id;
}
