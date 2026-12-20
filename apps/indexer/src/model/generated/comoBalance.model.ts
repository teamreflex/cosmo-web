import { Column, Entity, Index, PrimaryColumn } from "typeorm";
import * as marshal from "./marshal";

@Entity()
@Index("UQ_como_balance_owner_token_id", ["owner", "tokenId"], { unique: true })
export class ComoBalance {
  constructor(props?: Partial<ComoBalance>) {
    Object.assign(this, props);
  }

  // for some reason subsquid tries to cast this to ::text, so uuid won't work
  @PrimaryColumn({
    type: "varchar",
    length: 36,
  })
  id!: string;

  @Column("numeric", { nullable: false })
  tokenId!: number;

  @Column("text", { nullable: false })
  owner!: string;

  @Column("numeric", {
    transformer: marshal.bigintTransformer,
    nullable: false,
  })
  amount!: bigint;
}
