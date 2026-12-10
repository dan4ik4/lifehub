"""Persist list order and pins."""
from alembic import op
import sqlalchemy as sa

revision = "0024_list_placement"
down_revision = "0023_health_details"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("planning_lists", sa.Column("pinned", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("planning_lists", sa.Column("position", sa.Integer(), nullable=False, server_default="0"))
    op.execute("UPDATE planning_lists SET pinned = true WHERE system_key = 'shopping'")


def downgrade():
    op.drop_column("planning_lists", "position")
    op.drop_column("planning_lists", "pinned")
