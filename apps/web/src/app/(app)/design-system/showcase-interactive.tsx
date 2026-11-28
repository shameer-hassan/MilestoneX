"use client";

import * as React from "react";
import { toast } from "sonner";
import { ChevronDown, Info, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FormField } from "@/components/mx/form-field";

const WINDOWS = [
  { value: "10m", label: "10 minutes" },
  { value: "1d", label: "1 day" },
  { value: "7d", label: "7 days" },
];

export function FormDemo() {
  const [amount, setAmount] = React.useState("1.5x");
  const error = /^\d+(\.\d{1,18})?$/.test(amount) ? undefined : "Enter a number with up to 18 decimals, for example 1.5.";
  return (
    <form className="grid max-w-xl gap-5" onSubmit={(e) => e.preventDefault()} aria-label="Form field demonstration">
      <FormField label="Milestone title" hint="Shown to everyone who can open the agreement." required>
        {(p) => <Input {...p} placeholder="Wireframes" defaultValue="Wireframes" />}
      </FormField>
      <FormField label="Amount (ETH)" error={error} hint="Demonstration of an error state: edit the value to clear it." required>
        {(p) => <Input {...p} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
      </FormField>
      <FormField label="Review window" hint="Between 10 minutes and 90 days.">
        {(p) => (
          <Select defaultValue="1d">
            <SelectTrigger id={p.id} aria-describedby={p["aria-describedby"]}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WINDOWS.map((w) => (
                <SelectItem key={w.value} value={w.value}>
                  {w.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>
      <FormField label="Description" hint="Stored off-chain; only its hash goes on-chain.">
        {(p) => <Textarea {...p} rows={3} placeholder="What will be delivered?" />}
      </FormField>
      <FormField label="Disabled field">
        {(p) => <Input {...p} disabled defaultValue="Not editable" />}
      </FormField>
      <div className="flex flex-wrap gap-3">
        <Button type="submit">Save draft</Button>
        <Button type="button" variant="outline">
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function OverlayDemo() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Dialog>
        <DialogTrigger render={<Button variant="outline">Open dialog</Button>} />
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel this agreement?</DialogTitle>
            <DialogDescription>
              Demonstration only. Cancelling before activation returns any deposit to the funder.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline">Keep agreement</Button>} />
            <DialogClose render={<Button variant="destructive">Cancel agreement</Button>} />
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline">Actions<ChevronDown aria-hidden /></Button>} />
        <DropdownMenuContent align="start">
          <DropdownMenuLabel>Agreement #12 (demo)</DropdownMenuLabel>
          <DropdownMenuItem>View details</DropdownMenuItem>
          <DropdownMenuItem>Copy link</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem>
            <Trash2 aria-hidden /> Cancel agreement
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Tooltip>
        <TooltipTrigger
          render={
            <Button variant="ghost" size="icon" aria-label="What is the review window?">
              <Info aria-hidden />
            </Button>
          }
        />
        <TooltipContent>Time the approver has to accept or reject a submission.</TooltipContent>
      </Tooltip>

      <Button variant="secondary" onClick={() => toast.success("Transaction confirmed", { description: "Demonstration toast." })}>
        Success toast
      </Button>
      <Button variant="secondary" onClick={() => toast.error("Transaction failed", { description: "Demonstration toast." })}>
        Error toast
      </Button>
      <Button variant="secondary" onClick={() => toast.warning("Wrong network", { description: "Demonstration toast." })}>
        Warning toast
      </Button>
      <Button variant="secondary" onClick={() => toast.info("Indexing…", { description: "Demonstration toast." })}>
        Info toast
      </Button>
    </div>
  );
}

export function TabsDemo() {
  return (
    <Tabs defaultValue="as-funder" className="w-full">
      <TabsList>
        <TabsTrigger value="as-funder">As funder</TabsTrigger>
        <TabsTrigger value="as-recipient">As recipient</TabsTrigger>
        <TabsTrigger value="as-approver">As approver</TabsTrigger>
      </TabsList>
      <TabsContent value="as-funder" className="pt-4 text-body-sm text-muted-foreground">
        Demonstration content: agreements you created.
      </TabsContent>
      <TabsContent value="as-recipient" className="pt-4 text-body-sm text-muted-foreground">
        Demonstration content: agreements where you receive payment.
      </TabsContent>
      <TabsContent value="as-approver" className="pt-4 text-body-sm text-muted-foreground">
        Demonstration content: submissions waiting for your decision.
      </TabsContent>
    </Tabs>
  );
}
