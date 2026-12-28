using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Handyman.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class JobCancelledBy : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "cancelled_by_id",
                schema: "app",
                table: "jobs",
                type: "uuid",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "ix_jobs_cancelled_by_id",
                schema: "app",
                table: "jobs",
                column: "cancelled_by_id");

            migrationBuilder.AddForeignKey(
                name: "fk_jobs_users_cancelled_by_id",
                schema: "app",
                table: "jobs",
                column: "cancelled_by_id",
                principalSchema: "app",
                principalTable: "users",
                principalColumn: "id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "fk_jobs_users_cancelled_by_id",
                schema: "app",
                table: "jobs");

            migrationBuilder.DropIndex(
                name: "ix_jobs_cancelled_by_id",
                schema: "app",
                table: "jobs");

            migrationBuilder.DropColumn(
                name: "cancelled_by_id",
                schema: "app",
                table: "jobs");
        }
    }
}
