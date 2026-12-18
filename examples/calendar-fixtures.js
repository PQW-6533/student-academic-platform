// Synthetic, read-only adapters. Each owns the wire representation it accepts.
export function mockCalendars(model) {
  const sync = {at:'2026-03-01T00:00:00Z', revision:'a', complete:true};
  const outlook = {
    capabilities:{read:true},
    async read() {
      const row = {id:'A:B',subject:'Advising',start:{dateTime:'2026-03-08T09:00',timeZone:'America/Detroit'},
        end:{dateTime:'2026-03-08T10:00'}};
      const timezone = row.start.timeZone;
      return [{provider:'outlook',account:'campus',externalId:row.id,original:row,sync,
        title:row.subject,timezone,startAt:model.fromWall(row.start.dateTime,timezone),
        endAt:model.fromWall(row.end.dateTime,timezone),allDay:false}];
    },
  };
  const google = {
    capabilities:{read:true,recurrence:true},
    async read() {
      const row = {id:'A:B',summary:'Reading day',start:{date:'2026-03-08'},end:{date:'2026-03-09'},
        recurrence:['RRULE:FREQ=WEEKLY','EXDATE;VALUE=DATE:20260315']};
      return [{provider:'google',account:'campus',externalId:row.id,original:row,sync,
        title:row.summary,timezone:'Asia/Shanghai',startAt:row.start.date,endAt:row.end.date,
        allDay:true,recurrence:row.recurrence[0],exceptions:row.recurrence.slice(1)}];
    },
  };
  return [outlook,google];
}
