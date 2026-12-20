import {
  Column,
  Entity,
  Index,
  OneToMany,
  PrimaryColumn,
  type Relation,
} from "typeorm";
import { Objekt } from "./objekt.model";
import { Transfer } from "./transfer.model";

@Entity()
@Index("idx_collection_progress_totals", ["member", "class", "unobtainable"])
export class Collection {
  constructor(props?: Partial<Collection>) {
    Object.assign(this, props);
  }

  // for some reason subsquid tries to cast this to ::text, so uuid won't work
  @PrimaryColumn({
    type: "varchar",
    length: 36,
  })
  id!: string;

  @Index()
  @Column("text", { nullable: false })
  contract!: string;

  @Index()
  @Column("timestamp with time zone", { nullable: false })
  createdAt!: Date;

  @Index({ unique: true })
  @Column("text", { nullable: false })
  slug!: string;

  @Column("text", { nullable: false })
  collectionId!: string;

  @Index()
  @Column("text", { nullable: false })
  season!: string;

  @Column("text", { nullable: false })
  member!: string;

  @Column("text", { array: true, nullable: false })
  members!: string[];

  @Index()
  @Column("text", { nullable: false })
  artist!: string;

  @Index()
  @Column("text", { nullable: false })
  collectionNo!: string;

  @Column("text", { nullable: false })
  class!: string;

  @Column("text", { nullable: false })
  thumbnailImage!: string;

  @Column("text", { nullable: false })
  frontImage!: string;

  @Column({ type: "varchar", length: 255, nullable: true })
  frontMedia!: string | null;

  @Column("text", { nullable: false })
  backImage!: string;

  @Column("text", { nullable: false })
  backgroundColor!: string;

  @Column("text", { nullable: false })
  textColor!: string;

  @Column("text", { nullable: false })
  accentColor!: string;

  @Column("int4", { nullable: false })
  comoAmount!: number;

  @Index()
  @Column("text", { nullable: false })
  onOffline!: string;

  @Column({ type: "varchar", length: 255, nullable: true })
  bandImageUrl!: string | null;

  @Column("bool", { nullable: false, default: false })
  hasAudio!: boolean;

  @Column({ type: "varchar", length: 12, nullable: true })
  frontImageVersion!: string | null;

  @Column({ type: "varchar", length: 12, nullable: true })
  backImageVersion!: string | null;

  @Column("bool", { nullable: false, default: false })
  unobtainable!: boolean;

  @OneToMany(() => Transfer, (e) => e.collection)
  transfers!: Relation<Transfer[]>;

  @OneToMany(() => Objekt, (e) => e.collection)
  objekts!: Relation<Objekt[]>;
}
