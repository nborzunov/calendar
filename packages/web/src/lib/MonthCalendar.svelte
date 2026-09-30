<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { Calendar } from "framework7/types";
  import { f7ready } from "framework7-svelte";
  import type { Month } from "./api";
  import { DOT_COLOR, isoToLocalDate, localPartsToIso } from "./isoDate";

  let {
    month,
    neighbors = [],
    onOpenDay,
    onShowMonth,
  }: {
    month: Month;
    neighbors?: Month[];
    onOpenDay: (iso: string) => void;
    onShowMonth: (year: number, month: number) => void;
  } = $props();

  let host = $state<HTMLDivElement | null>(null);
  let calendar = $state<Calendar.Calendar | null>(null);
  let syncing = false;

  function eventsFor(views: Month[]): Calendar.Parameters["events"] {
    const events: { date: Date; color: string }[] = [];
    for (const view of views) {
      for (const cell of view.days) {
        if (!cell.inMonth) continue;
        const seen = new Set<string>();
        for (const color of cell.dots) {
          if (seen.has(color)) continue;
          seen.add(color);
          events.push({ date: isoToLocalDate(cell.date), color: DOT_COLOR[color] ?? DOT_COLOR.none });
        }
      }
    }
    return events as Calendar.Parameters["events"];
  }

  onMount(() => {
    const node = host;
    if (!node) return;
    f7ready((f7) => {
      calendar = f7.calendar.create({
        containerEl: node,
        value: [isoToLocalDate(`${month.year}-${String(month.month).padStart(2, "0")}-01`)],
        firstDay: 1,
        weekHeader: true,
        toolbar: true,
        header: false,
        footer: false,
        events: eventsFor([month, ...neighbors]),
        on: {
          dayClick(_instance, _dayEl, year, monthIndex, day) {
            onOpenDay(localPartsToIso(year, monthIndex, day));
          },
          monthYearChangeEnd(_instance, year, monthIndex) {
            if (syncing) return;
            onShowMonth(year, monthIndex + 1);
          },
        },
      });
      calendar.value = [];
      calendar.update();
    });
  });

  $effect(() => {
    const view = month;
    const extra = neighbors;
    const instance = calendar;
    if (!instance) return;
    instance.params.events = eventsFor([view, ...extra]);
    if (instance.currentYear === view.year && instance.currentMonth === view.month - 1) {
      instance.update();
      return;
    }
    syncing = true;
    instance.setYearMonth(view.year, view.month - 1, 0);
    syncing = false;
  });

  onDestroy(() => {
    calendar?.destroy();
    calendar = null;
  });
</script>

<div class="month-calendar" bind:this={host}></div>
