"""Store page-numbered quotations independently of book notes."""
from alembic import op
import sqlalchemy as sa
from app.core.database import UTCDateTime

revision = "0025_book_quotes"
down_revision = "0024_list_placement"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "book_quotes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("book_id", sa.Uuid(), sa.ForeignKey("books.id", ondelete="CASCADE"), nullable=False),
        sa.Column("page", sa.Integer(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_at", UTCDateTime(), nullable=False),
        sa.Column("updated_at", UTCDateTime(), nullable=False),
        sa.Column("deleted_at", UTCDateTime()),
    )
    for column in ("user_id", "book_id", "deleted_at"):
        op.create_index(f"ix_book_quotes_{column}", "book_quotes", [column])


def downgrade():
    op.drop_table("book_quotes")
